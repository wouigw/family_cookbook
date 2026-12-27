# 多阶段不必要：运行时只需要 Express，直接基于官方 Node 镜像
FROM node:24-slim

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data

WORKDIR /app

# 仅安装生产依赖（playwright-core / tailwindcss 等开发依赖不会进入镜像）
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# 服务端代码与已编译好的静态资源
COPY server/src ./src
COPY public ./public

# 数据与上传图片落在挂载卷，以非 root 用户运行
RUN mkdir -p /app/data/uploads && chown -R node:node /app/data
USER node

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
