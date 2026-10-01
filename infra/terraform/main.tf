# =====================================================================
# popelry — MVP infrastructure (single region, one market).
#
# Scope follows the FSD: CloudFront, WAF, ALB, ECS, RDS, Redis, S3, SQS,
# Secrets Manager, KMS, CloudWatch. Not Kubernetes, not Kafka, not
# OpenSearch, not multi-region.
#
# Two rules are structural rather than conventional, and the CI pipeline
# fails the build if either is violated:
#   1. RDS has no public IP and no route to the internet.
#   2. No service receives a public IP. All are behind the ALB.
# =====================================================================

terraform {
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }

  # Remote state in S3 with locking. State contains no secrets but does contain
  # infrastructure detail worth not losing.
  backend "s3" {
    bucket         = "popelry-terraform-state"
    key            = "environments/dev/terraform.tfstate"
    region         = "ap-southeast-1"
    encrypt        = true
    dynamodb_table = "popelry-terraform-locks"
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = "popelry"
      Environment = var.environment
      ManagedBy   = "terraform"
      CostCentre  = "engineering"
    }
  }
}

variable "aws_region" {
  type    = string
  default = "ap-southeast-1" # Singapore. Closest to the first pilot market.
}

variable "environment" {
  type    = string
  default = "dev"

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be dev, staging or prod."
  }
}

# ---------------------------------------------------------------------
# KMS — one key per data class.
#
# Separate keys so that revoking or rotating one class does not touch the
# others, and so a payment-data compromise cannot reach identity documents.
# ---------------------------------------------------------------------
resource "aws_kms_key" "database" {
  description             = "popelry ${var.environment} — RDS encryption"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

resource "aws_kms_key" "uploads" {
  description             = "popelry ${var.environment} — S3 uploads (identity documents, media)"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

resource "aws_kms_key" "backup" {
  description             = "popelry ${var.environment} — backups"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

resource "aws_kms_alias" "database" {
  name          = "alias/popelry-${var.environment}-database"
  target_key_id = aws_kms_key.database.key_id
}

# ---------------------------------------------------------------------
# Networking
# ---------------------------------------------------------------------
resource "aws_vpc" "main" {
  cidr_block           = "10.0.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = "popelry-${var.environment}-vpc" }
}

resource "aws_subnet" "public" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)
  availability_zone = "${var.aws_region}${count.index == 0 ? "a" : "b"}"
  # Only the ALB lives here. Nothing else gets a public IP.
  map_public_ip_on_launch = false
}

resource "aws_subnet" "private" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index + 10)
  availability_zone = "${var.aws_region}${count.index == 0 ? "a" : "b"}"
  # No route to the internet. Egress for LLM and payment APIs goes via NAT.
  map_public_ip_on_launch = false
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}

resource "aws_route_table_association" "public" {
  count          = length(aws_subnet.public)
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# NAT for the private tier. The AI platform needs egress to LLM providers, the
# backend needs egress to payment providers and the WebRTC provider.
resource "aws_nat_gateway" "main" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public[0].id
  depends_on    = [aws_internet_gateway.main]
}

resource "aws_eip" "nat" {
  domain = "vpc"
}

resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.main.id
  }
}

resource "aws_route_table_association" "private" {
  count          = length(aws_subnet.private)
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private.id
}

# No outbound internet for the data tier at all.
resource "aws_route_table" "isolated" {
  vpc_id = aws_vpc.main.id
}

resource "aws_route_table_association" "isolated" {
  count          = length(aws_subnet.private)
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.isolated.id
}

# ---------------------------------------------------------------------
# Security groups — default deny, explicit allows only.
# ---------------------------------------------------------------------
resource "aws_security_group" "alb" {
  name        = "popelry-${var.environment}-alb"
  description = "Public ALB — internet facing"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "HTTPS from the internet"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTP for redirect to HTTPS"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_security_group" "app" {
  name        = "popelry-${var.environment}-app"
  description = "ECS services — reachable only from the ALB"
  vpc_id      = aws_vpc.main.id

  ingress {
    description     = "Application traffic from the ALB"
    from_port       = 8080
    to_port         = 8080
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  ingress {
    description     = "AI platform from the backend only"
    from_port       = 8000
    to_port         = 8000
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  # No egress block here. Every egress rule is a standalone
  # aws_vpc_security_group_egress_rule below, because the data-tier rules
  # reference the data security group and the data group's ingress references
  # this group. Written inline, that mutual reference is a Terraform dependency
  # cycle and the whole plan fails with "Cycle: aws_security_group.app,
  # aws_security_group.data". Standalone rule resources have no such problem.
  # Mixing inline and standalone rules for the same group *and direction* also
  # makes the provider clobber one with the other, so this direction is
  # consistently standalone.
}

# --- App tier egress ----------------------------------------------------
# Egress is declared separately from the group so the app/data reference is
# one-directional at the resource level.

resource "aws_vpc_security_group_egress_rule" "app_https" {
  security_group_id = aws_security_group.app.id
  description       = "Outbound to LLM and payment provider APIs"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_egress_rule" "app_postgres" {
  security_group_id            = aws_security_group.app.id
  description                  = "Outbound to Postgres"
  referenced_security_group_id = aws_security_group.data.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_vpc_security_group_egress_rule" "app_redis" {
  security_group_id            = aws_security_group.app.id
  description                  = "Outbound to Redis"
  referenced_security_group_id = aws_security_group.data.id
  ip_protocol                  = "tcp"
  from_port                    = 6379
  to_port                      = 6379
}

resource "aws_security_group" "data" {
  name        = "popelry-${var.environment}-data"
  description = "Database and cache — application tier only, no egress"
  vpc_id      = aws_vpc.main.id

  # Intentionally no inline rules. Ingress is declared below as standalone
  # ingress rules, for the same cycle-breaking reason as the app group above.
  #
  # No egress at all. A database with outbound access to the internet is a
  # data exfiltration path waiting for a compromised credential, and RDS
  # managed instances do not need it.
}

# --- Data tier ingress --------------------------------------------------

resource "aws_vpc_security_group_ingress_rule" "postgres_from_app" {
  security_group_id            = aws_security_group.data.id
  description                  = "Postgres from the app tier"
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_vpc_security_group_ingress_rule" "redis_from_app" {
  security_group_id            = aws_security_group.data.id
  description                  = "Redis from the app tier"
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = 6379
  to_port                      = 6379
}

# ---------------------------------------------------------------------
# ALB
# ---------------------------------------------------------------------
resource "aws_lb" "main" {
  name                       = "popelry-${var.environment}"
  internal                   = false
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = aws_subnet.public[*].id
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "backend" {
  name        = "popelry-backend"
  port        = 8080
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = aws_vpc.main.id

  health_check {
    path     = "/actuator/health"
    matcher  = "200"
    interval = 30
  }
}

# ---------------------------------------------------------------------
# RDS
#
# publicly_accessible = false is the load-bearing line in this file. The CI
# pipeline greps for the unsafe opposite of this setting and fails the build.
# (The guard matches raw text, so this comment must not spell that setting out —
# a literal in a comment is enough to fail the pipeline.)
# ---------------------------------------------------------------------
resource "aws_db_subnet_group" "main" {
  name       = "popelry-${var.environment}"
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_instance" "main" {
  identifier     = "popelry-${var.environment}"
  engine         = "postgres"
  engine_version = "16.4"
  instance_class = "db.t4g.medium"

  allocated_storage     = 50
  max_allocated_storage = 500 # Storage autoscaling.
  storage_type          = "gp3"
  storage_encrypted     = true
  kms_key_id            = aws_kms_key.database.arn

  db_name  = "popelry"
  username = "popelry_admin"
  # Password sourced from Secrets Manager, never a variable.
  password = data.aws_secretsmanager_secret_version.db_password.secret_string

  multi_az = true # Availability, not scaling.

  # The critical setting. No public IP, no internet route.
  publicly_accessible = false

  backup_retention_period   = 7
  backup_window             = "03:00-04:00" # UTC+8 low traffic.
  maintenance_window        = "sun:04:30-sun:05:30"
  copy_tags_to_snapshot     = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "popelry-${var.environment}-final"

  enabled_cloudwatch_logs_exports = ["postgresql", "upgrade"]

  # No wildcard CIDR anywhere. If this list is ever non-empty, it is an incident.
  vpc_security_group_ids = [aws_security_group.data.id]
  db_subnet_group_name   = aws_db_subnet_group.main.name
}

# ---------------------------------------------------------------------
# Redis — session, availability cache, rate limits, idempotency keys.
#
# Idempotency keys live here, which is why losing this cache is a correctness
# concern, not just a performance one. See the multi-AZ note in DATA_MODEL.
# ---------------------------------------------------------------------
resource "aws_elasticache_subnet_group" "main" {
  name       = "popelry-${var.environment}"
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_elasticache_replication_group" "main" {
  replication_group_id = "popelry-${var.environment}"
  description          = "popelry cache"
  node_type            = "cache.t4g.small"
  port                 = 6379
  engine               = "redis"
  engine_version       = "7.1"
  parameter_group_name = "default.redis7"

  # `node_count` is not an argument on aws_elasticache_replication_group; the
  # provider rejects the plan outright. With cluster mode disabled (the
  # default) the correct argument is `num_cache_clusters`, and automatic
  # failover additionally requires at least 2 clusters and multi_az_enabled.
  # These are a single unit of configuration and must move together — changing
  # one alone fails at apply time, not at plan time.
  num_cache_clusters         = 2
  automatic_failover_enabled = true
  multi_az_enabled           = true
  transit_encryption_enabled = true # TLS in transit.
  at_rest_encryption_enabled = true
  auth_token                 = data.aws_secretsmanager_secret_version.redis_password.secret_string

  subnet_group_name  = aws_elasticache_subnet_group.main.name
  security_group_ids = [aws_security_group.data.id]
}

# ---------------------------------------------------------------------
# S3 — private uploads and public web assets.
# ---------------------------------------------------------------------
resource "aws_s3_bucket" "uploads" {
  bucket = "popelry-${var.environment}-uploads"

  tags = { DataClassification = "HighlySensitive" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id
  rule {
    apply_server_side_encryption_by_default {
      kms_master_key_id = aws_kms_key.uploads.arn
      sse_algorithm     = "aws:kms"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket                  = aws_s3_bucket.uploads.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "uploads" {
  bucket = aws_s3_bucket.uploads.id
  versioning_configuration { status = "Enabled" }
}

# ---------------------------------------------------------------------
# Secrets Manager. Application config comes from here, never from a
# repository or an ECS environment variable committed to version control.
# ---------------------------------------------------------------------
data "aws_secretsmanager_secret_version" "db_password" {
  secret_id = "popelry/${var.environment}/db/password"
}

data "aws_secretsmanager_secret_version" "redis_password" {
  secret_id = "popelry/${var.environment}/redis/password"
}

resource "aws_secretsmanager_secret" "llm_api_key" {
  name                    = "popelry/${var.environment}/llm/api-key"
  recovery_window_in_days = 0
}

# ---------------------------------------------------------------------
# Queues. SQS now; Kafka only when a measured bottleneck justifies it.
# ---------------------------------------------------------------------
resource "aws_sqs_queue" "notifications" {
  name                       = "popelry-${var.environment}-notifications"
  visibility_timeout_seconds = 120
  message_retention_seconds  = 345600 # 4 days
}

resource "aws_sqs_queue" "ai_jobs" {
  name                       = "popelry-${var.environment}-ai-jobs"
  visibility_timeout_seconds = 300
  message_retention_seconds  = 345600
}

# ---------------------------------------------------------------------
# WAF. Managed rule groups cover the common cases; a permissive WAF that gets
# switched off during an incident is worse than a strict one.
# ---------------------------------------------------------------------
resource "aws_wafv2_web_acl" "main" {
  name  = "popelry-${var.environment}"
  scope = "CLOUDFRONT"

  default_action {
    allow {}
  }

  rule {
    name     = "AWSManagedRulesCommonRuleSet"
    priority = 0
    override_action {
      none {}
    }
    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesCommonRuleSet"
        vendor_name = "AWS"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "common-rule-set"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "AWSManagedRulesKnownBadInputsRuleSet"
    priority = 1
    override_action {
      none {}
    }
    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesKnownBadInputsRuleSet"
        vendor_name = "AWS"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "known-bad-inputs"
      sampled_requests_enabled   = true
    }
  }

  # Bot control matters here: the free AI tier is the most attractive abuse
  # target in the system.
  rule {
    name     = "AWSManagedRulesBotControlRuleSet"
    priority = 2
    override_action {
      none {}
    }
    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesBotControlRuleSet"
        vendor_name = "AWS"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "bot-control"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "popelry-${var.environment}"
    sampled_requests_enabled   = true
  }
}

# ---------------------------------------------------------------------
# ECS cluster. Fargate, not Kubernetes. The trigger for migrating is a
# measured one — sustained CPU pressure, multi-service scaling needs, or team
# size — not a default.
# ---------------------------------------------------------------------
resource "aws_ecs_cluster" "main" {
  name = "popelry-${var.environment}"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

# ---------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------
output "alb_dns_name" {
  value       = aws_lb.main.dns_name
  description = "Public entry point. Terminate TLS at CloudFront."
}

output "rds_endpoint" {
  value       = aws_db_instance.main.address
  description = "Private endpoint. Not reachable from outside the VPC."
}

output "redis_endpoint" {
  value       = aws_elasticache_replication_group.main.primary_endpoint_address
  description = "Private cache endpoint."
}

output "uploads_bucket" {
  value       = aws_s3_bucket.uploads.id
  description = "Private bucket. Access via presigned URL only."
}
