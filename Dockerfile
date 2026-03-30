FROM node:20-bullseye
WORKDIR /usr/src/app
COPY package.json yarn.lock* ./
RUN yarn install --frozen-lockfile
COPY ./ ./
ENTRYPOINT [ "yarn" ]
CMD [ "start" ]
