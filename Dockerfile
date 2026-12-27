FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY next.config.ts tsconfig.json ./
COPY src ./src
COPY public ./public
COPY messages ./messages
COPY replay/recordings ./replay/recordings
ARG NEXT_PUBLIC_COORDINATOR_URL=https://ekido.xyz/sepolia
ARG NEXT_PUBLIC_COORDINATOR_WS=wss://ekido.xyz/sepolia/ws/jobs/{job}
ARG NEXT_PUBLIC_EVENT_SOURCE=live
ARG NEXT_PUBLIC_CHAIN_ID=84532
ARG NEXT_PUBLIC_SIGNED_JOBS=1
ARG NEXT_PUBLIC_ESCROW_ADDRESS=0x1BF65f755457a92850009c88AFb337Ec57745a22
RUN EKIDO_STANDALONE=1 npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOME=/tmp PORT=3101
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
RUN rm -rf .next/cache && ln -s /tmp/next-cache .next/cache
USER 10001:10001
EXPOSE 3101
CMD ["sh", "-ec", "mkdir -p /tmp/next-cache && HOSTNAME=0.0.0.0 exec node server.js"]
