# =====================================================================
# Dockerfile — [TV5 - Nhóm 5: Đóng gói & Triển khai ứng dụng Web]
# Đóng gói ứng dụng Node.js + Express + SSR EJS chuẩn Production nhẹ
# =====================================================================
FROM node:20-alpine

# Cài đặt múi giờ chuẩn Việt Nam (Asia/Ho_Chi_Minh) cho container
RUN apk add --no-cache tzdata
ENV TZ=Asia/Ho_Chi_Minh

WORKDIR /app

# Tối ưu Docker layer cache: chỉ cài lại thư viện khi package.json đổi
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

# Sao chép mã nguồn ứng dụng
COPY . .

EXPOSE 3000

# Kiểm tra sức khỏe container Web tự động mỗi 30 giây
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/gioi-thieu > /dev/null || exit 1

CMD ["npm", "start"]
