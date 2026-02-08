FROM node:20-bookworm

WORKDIR /app

COPY package.json ./
COPY tsconfig.base.json ./
COPY apps/orchestrator/package.json ./apps/orchestrator/package.json

RUN npm install

COPY apps/orchestrator ./apps/orchestrator

RUN npm run -w @thin-ide/orchestrator build

EXPOSE 8787

CMD ["npm", "run", "-w", "@thin-ide/orchestrator", "start"]
