# React Native (Expo) client image.
#
# What this can and cannot do, stated plainly because it is the question this
# file gets asked: **an Android/iOS build cannot run inside a container on this
# machine.** An emulator needs KVM and a display server that Windows Docker
# Desktop does not provide, and there is no iOS runtime outside macOS at all.
# What a container *can* run is the same React Native app rendered through
# react-native-web — same entry point, same components, same API clients — which
# is what proves the bundle builds and the screens actually render.
#
# The APK/IPA path is `flutter build` / `gradlew assembleRelease` in a build
# image, i.e. an artifact produced by a container rather than a process running
# in one.

FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# Expo inlines `EXPO_PUBLIC_*` into the bundle when Metro builds it, so this is
# a *build* argument, not runtime configuration: changing it means rebuilding
# the image, which is the honest consequence of a value baked into JavaScript.
ARG EXPO_PUBLIC_API_BASE_URL=http://localhost:8080
ENV EXPO_PUBLIC_API_BASE_URL=${EXPO_PUBLIC_API_BASE_URL}

COPY . .
# Static export: Metro bundles the whole app once, and what ships is plain
# files. No dev server, no Metro, no hot-reload runtime in the image.
RUN npx expo export --platform web --output-dir dist

FROM nginx:1.27-alpine AS runner
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
