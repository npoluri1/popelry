# syntax=docker/dockerfile:1.7
# Multi-stage: a build stage with the full JDK, a runtime stage with a JRE only.
# Shipping a JDK to production is shipping a compiler to anyone who finds a way in.

FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build

# Build in one step rather than warming a dependency-only layer first.
#
# `dependency:go-offline` is deliberately not used. It resolves
# `com.yubico:webauthn-server-core`'s transitive `jackson-dataformat-cbor`,
# whose POM points at a jackson SNAPSHOT that does not exist in central — and
# without the Spring Boot parent's jackson-bom in scope it cannot be overridden
# (see the note on the yubico dependency in pom.xml). The result was a backend
# image that could not be built at all, which is why `make up-apps` failed on a
# fresh machine. `package` runs with the effective POM and resolves the same
# graph correctly.
#
# The mounted /root/.m2 cache still keeps repeat builds fast; what is lost is
# only the "pom changed?" layer split, which is a build-time optimisation, not a
# correctness property.
COPY pom.xml .
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -B -q package -DskipTests

# ---------------------------------------------------------------------------

FROM eclipse-temurin:21-jre-jammy AS runtime

# curl for the healthcheck, nothing else. A shell in the image is a shell an
# attacker gets if they get code execution.
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*

# Never run as root. A container escape should not start with uid 0.
RUN groupadd --system --gid 1001 popelry \
 && useradd --system --uid 1001 --gid popelry --no-create-home popelry

WORKDIR /app
COPY --from=build --chown=popelry:popelry /build/target/*.jar app.jar

USER popelry
EXPOSE 8080

ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -XX:+UseZGC -XX:+ExitOnOutOfMemoryError"

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS http://localhost:8080/actuator/health/readiness || exit 1

ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
