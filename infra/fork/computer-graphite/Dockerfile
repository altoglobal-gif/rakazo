# syntax=docker/dockerfile:1
# FORK(alto): Graphite theme + dock bar layered on top of the upstream Rakazo computer image.
# Nothing upstream changes here: the image only adds packages and replaces the desktop config
# files the upstream runtime already reads (/etc/rakazo/fluxbox/*, copied per display by
# packages/core/src/node/desktop-runtime.ts).
#
# Pin BASE_IMAGE to an upstream digest in CI, e.g.
#   ghcr.io/elie222/rakazo/computer@sha256:<digest>
ARG BASE_IMAGE=ghcr.io/elie222/rakazo/computer:edge
FROM ${BASE_IMAGE}

USER root

# Files and Editor icons in the dock. Set EXTRA_APPS="" to ship Browser + Terminal only.
ARG EXTRA_APPS="pcmanfm mousepad"

# The base image preloads nss_wrapper for uid 1000; apt must run without it.
RUN env -u LD_PRELOAD sh -eux -c '\
    apt-get update; \
    apt-get install -y --no-install-recommends \
      tint2 \
      feh \
      papirus-icon-theme \
      fonts-thai-tlwg \
      tzdata \
      ${EXTRA_APPS}; \
    rm -rf /var/lib/apt/lists/*; \
    mkdir -p /usr/share/rakazo/graphite /etc/rakazo/tint2; \
    convert -size 16x16 "xc:#0e0f11" /usr/share/rakazo/graphite/wallpaper.png'

COPY --chmod=644 fluxbox.init /etc/rakazo/fluxbox/init
COPY --chmod=644 fluxbox.apps /etc/rakazo/fluxbox/apps
COPY --chmod=644 styles/rakazo-graphite /usr/share/fluxbox/styles/rakazo-graphite
COPY --chmod=644 tint2/dock.tint2rc /etc/rakazo/tint2/dock.tint2rc
COPY --chmod=644 tint2/topbar.tint2rc /etc/rakazo/tint2/topbar.tint2rc
COPY --chmod=755 rakazo-desktop-extras /usr/local/bin/rakazo-desktop-extras
COPY --chmod=755 fluxbox-wrapper /usr/local/bin/rakazo-fluxbox-wrapper

# Strip CR in case the build context came from a CRLF checkout (same guard as upstream).
RUN env -u LD_PRELOAD sed -i 's/\r$//' \
      /etc/rakazo/fluxbox/init /etc/rakazo/fluxbox/apps \
      /usr/share/fluxbox/styles/rakazo-graphite \
      /etc/rakazo/tint2/dock.tint2rc /etc/rakazo/tint2/topbar.tint2rc \
      /usr/local/bin/rakazo-desktop-extras /usr/local/bin/rakazo-fluxbox-wrapper

# fluxbox does not run session.screen0.rootCommand in this build, so the dock cannot start from
# the init file. Every screen starts `fluxbox` through PATH, so the wrapper is the one hook that
# covers the primary screen and each Team screen alike.
RUN set -eux; \
    mv /usr/bin/fluxbox /usr/bin/fluxbox.real; \
    ln -s /usr/local/bin/rakazo-fluxbox-wrapper /usr/bin/fluxbox; \
    /usr/bin/fluxbox.real -version >/dev/null 2>&1 || true

# Clock in the top bar. The supervisor does not set TZ, so this default applies.
ENV TZ=Asia/Bangkok

LABEL rakazo.fork.theme="graphite-dock"

# Same user as upstream; the base image's own USER line already ends at 1000:1000.
USER 1000:1000
