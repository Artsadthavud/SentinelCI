FROM node:22-alpine

WORKDIR /app

ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/

RUN npm ci --workspace=@scanner/web --include-workspace-root

COPY apps/web apps/web

RUN npm run build --workspace=@scanner/web

EXPOSE 3000

CMD ["npm", "run", "start", "--workspace=@scanner/web"]
