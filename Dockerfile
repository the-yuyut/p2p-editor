FROM node:20-bullseye
WORKDIR /usr/src/app
COPY package.json yarn.lock* ./
RUN yarn install --frozen-lockfile
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
COPY ./ ./
ENTRYPOINT [ "/usr/local/bin/docker-entrypoint.sh" ]
CMD [ "start" ]
