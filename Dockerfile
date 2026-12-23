# Static build of the game, served by nginx behind kamal-proxy (plan §0.27).

# Keep the Node major in step with .nvmrc.
FROM node:26-alpine3.25 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# prebuild generates the JSON schemas and the placeholder audio, then validates the content.
RUN npm run build

FROM nginx:1.29-alpine3.23
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
