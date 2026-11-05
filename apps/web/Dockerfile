# Web app image — the public site (F2/F3/F4 pages included).
#
# Two stages for one reason: the build stage needs devDependencies (typescript,
# eslint, the test toolchain) and the runtime does not. Shipping the build
# toolchain to a container that only serves `next start` doubles the image and
# adds every dev dependency's advisory surface to something that faces the
# internet.
#
# node:24-alpine matches the Node the app is developed against (package.json
# engines and the local toolchain), so `next build` behaves identically inside
# and outside the image.

FROM node:24-alpine AS build
WORKDIR /app

# Dependencies first, cached on their own: a source-only change must not
# re-run `npm ci`, which is the slowest step in this file by an order of
# magnitude.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# The i18n catalogues (`src/messages/*.json`) are committed, so the build needs
# no generator — and `npm run i18n` could not run here in any case: it lives in
# `scripts/`, which is outside this build context. `npm run i18n:check` runs on
# the host and in CI, where the whole repo is present.
RUN npm run build
# Trim devDependencies so the runner stage only carries production deps.
# `npm prune` on Alpine can hang on large trees; fall back to a fast clean
# install into a separate node_modules layout instead.
RUN rm -rf node_modules && npm ci --omit=dev

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

COPY --from=build /app ./

EXPOSE 3000

# A container that only reports its own health is a container nobody can act
# on, so the healthcheck asks for a real page rather than a process liveness.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/en').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
