-- ============================================================================
-- 04_extended_seed_data.sql — [TV4 - Dữ liệu mở rộng gấp đôi (~2x) 10 bảng]
-- Mục đích:
--   1. Mở rộng gấp đôi dữ liệu test toàn bộ 10 bảng (40 users, 61 stations,
--      62 routes, 8 seat_layouts, 24 buses, 16 articles, ~140 trips, ~300 stops,
--      ~80 bookings & ~140+ tickets).
--   2. Phủ 100% các trường hợp biên khi demo & bảo vệ đồ án:
--      - Đủ 5/5 trạng thái vòng đời chuyến (draft, active, departed, completed, cancelled)
--      - Đủ 5/5 trạng thái đơn đặt chỗ (pending 10p, paid >=24h, paid <24h, checked_in, cancelled, expired)
--      - Có sẵn 10 đơn Guest Checkout (user_id IS NULL)
--      - Có dữ liệu doanh thu trải rộng 3 tháng liên tiếp (tháng -2, tháng -1, tháng hiện tại)
--        cho biểu đồ Chart.js theo ngày & theo tháng tại /admin/dashboard
--      - Có các chuyến trọng điểm lấp đầy 40%-60% ghế để sơ đồ ghế & KPI % lấp đầy sinh động
--      - Có bản ghi ngưng hoạt động (bến/tuyến inactive, xe bảo trì, bài viết nháp)
--   3. Idempotent 100%: Chạy lại nhiều lần không sinh trùng lặp bản ghi.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. USERS (+20 tài khoản -> tổng 40 users; mật khẩu mẫu: 123456)
-- ============================================================================
INSERT INTO users (full_name, email, phone, password_hash, role, is_verified, is_active)
VALUES
('Nguyễn Đức Trung (Quản trị 2)', 'admin2@busticket.vn', '0901000010', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'admin', TRUE, TRUE),
('Nhân Viên Soát Vé Cần Thơ', 'staff.cantho@busticket.vn', '0901000011', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'staff', TRUE, TRUE),
('Nhân Viên Soát Vé Đà Nẵng', 'staff.danang@busticket.vn', '0901000012', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'staff', TRUE, TRUE),
('Nhân Viên Soát Vé Nha Trang', 'staff.nhatrang@busticket.vn', '0901000013', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'staff', TRUE, TRUE),
('Nguyễn Minh Khôi', 'khoi.nguyen@gmail.com', '0911100001', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Trần Ngọc Hân', 'han.tran@gmail.com', '0911100002', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Lê Quốc Khánh', 'khanh.le@gmail.com', '0911100003', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Phạm Thanh Thảo', 'thao.pham@gmail.com', '0911100004', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Hoàng Gia Bảo', 'bao.hoang@gmail.com', '0911100005', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Võ Mỹ Duyên', 'duyen.vo@gmail.com', '0911100006', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Đặng Nhật Minh', 'minh.dang@gmail.com', '0911100007', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Bùi Thị Hồng Nhung', 'nhung.bui@gmail.com', '0911100008', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Ngô Anh Tuấn', 'tuan.ngo@gmail.com', '0911100009', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Dương Khánh Vy', 'vy.duong@gmail.com', '0911100010', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Huỳnh Tấn Phát', 'phat.huynh@gmail.com', '0911100011', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Lâm Bảo Trâm', 'tram.lam@gmail.com', '0911100012', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Châu Minh Hiếu', 'hieu.chau@gmail.com', '0911100013', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', FALSE, TRUE),
('Mai Phương Linh', 'linh.mai@gmail.com', '0911100014', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', FALSE, TRUE),
('Tô Văn Khoa (Bị khóa 1)', 'khoa.locked@gmail.com', '0911100015', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, FALSE),
('Đinh Hải Yến (Bị khóa 2)', 'yen.locked@gmail.com', '0911100016', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, FALSE)
ON CONFLICT (email) DO NOTHING;

-- Đảm bảo toàn bộ tài khoản seed (kể cả từ kaggle_seed.sql) dùng đúng hash bcrypt chuẩn của mật khẩu '123456'
UPDATE users
   SET password_hash = '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS'
 WHERE password_hash = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

-- ============================================================================
-- 2. STATIONS (+30 bến xe & điểm đón/trả -> tổng 61 bến, có 2 bến ngưng HĐ)
-- ============================================================================
INSERT INTO stations (name, province, address, is_main_station, is_active)
SELECT v.name, v.province, v.address, v.is_main_station, v.is_active
FROM (VALUES
  ('Bến xe Giáp Bát', 'Hà Nội', 'Km6 Giải Phóng, Hoàng Mai, Hà Nội', TRUE, TRUE),
  ('Bến xe Nước Ngầm', 'Hà Nội', '01 Ngọc Hồi, Hoàng Liệt, Hoàng Mai, Hà Nội', TRUE, TRUE),
  ('Bến xe Gia Lâm', 'Hà Nội', '09 Ngô Gia Khảm, Long Biên, Hà Nội', TRUE, TRUE),
  ('Bến xe Bắc Ninh', 'Bắc Ninh', 'Đường Nguyễn Du, Ninh Xá, TP. Bắc Ninh', TRUE, TRUE),
  ('Bến xe Trung tâm Thái Nguyên', 'Thái Nguyên', 'Đường Việt Bắc, Đồng Quang, TP. Thái Nguyên', TRUE, TRUE),
  ('Bến xe Việt Trì', 'Phú Thọ', 'Đại lộ Hùng Vương, Tiên Cát, TP. Việt Trì', TRUE, TRUE),
  ('Bến xe Hải Dương', 'Hải Dương', '01 Hồng Quang, Quang Trung, TP. Hải Dương', TRUE, TRUE),
  ('Bến xe Nam Định', 'Nam Định', 'Đường Điện Biên, Lộc Hòa, TP. Nam Định', TRUE, TRUE),
  ('Bến xe Phía Bắc Thanh Hóa', 'Thanh Hóa', 'QL1A, Đông Tân, TP. Thanh Hóa', TRUE, TRUE),
  ('Bến xe Đông Hà', 'Quảng Trị', '425 Lê Duẩn, Đông Lương, TP. Đông Hà', TRUE, TRUE),
  ('Bến xe Tam Kỳ', 'Quảng Nam', 'Phan Bội Châu, Tân Thạnh, TP. Tam Kỳ', TRUE, TRUE),
  ('Bến xe Quảng Ngãi', 'Quảng Ngãi', '02 Trần Khánh Dư, Nghĩa Chánh, TP. Quảng Ngãi', TRUE, TRUE),
  ('Bến xe Phú Lâm (Tuy Hòa)', 'Phú Yên', 'QL1A, Phú Lâm, TP. Tuy Hòa, Phú Yên', TRUE, TRUE),
  ('Bến xe Đức Long Gia Lai', 'Gia Lai', '43 Lý Nam Đế, Trà Bá, TP. Pleiku, Gia Lai', TRUE, TRUE),
  ('Bến xe Phía Nam Buôn Ma Thuột', 'Đắk Lắk', 'Đường Võ Văn Kiệt, Khánh Xuân, TP. Buôn Ma Thuột', TRUE, TRUE),
  ('Bến xe Tỉnh Ninh Thuận', 'Ninh Thuận', '52 Quốc Lộ 1A, Đài Sơn, TP. Phan Rang - Tháp Chàm', TRUE, TRUE),
  ('VP Mũi Né', 'Bình Thuận', '128 Nguyễn Đình Chiểu, Hàm Tiến, TP. Phan Thiết', FALSE, TRUE),
  ('VP Long Hải', 'Bà Rịa - Vũng Tàu', 'Đường Võ Thị Sáu, Thị trấn Long Hải, Long Đất', FALSE, TRUE),
  ('Bến xe Biên Hòa', 'Đồng Nai', '04 Nguyễn Ái Quốc, Quang Vinh, TP. Biên Hòa', TRUE, TRUE),
  ('Bến xe Bình Dương', 'Bình Dương', 'Đường 30/4, Chánh Nghĩa, TP. Thủ Dầu Một', TRUE, TRUE),
  ('Bến xe Tiền Giang (Mỹ Tho)', 'Tiền Giang', '42 Ấp Bắc, Phường 10, TP. Mỹ Tho', TRUE, TRUE),
  ('Bến xe Bến Tre', 'Bến Tre', '303 Đoàn Hoàng Minh, Phú Tân, TP. Bến Tre', TRUE, TRUE),
  ('Bến xe Vĩnh Long', 'Vĩnh Long', '01E Đinh Tiên Hoàng, Phường 8, TP. Vĩnh Long', TRUE, TRUE),
  ('Bến xe Cao Lãnh', 'Đồng Tháp', '120 Nguyễn Huệ, Mỹ Phú, TP. Cao Lãnh', TRUE, TRUE),
  ('Bến xe Long Xuyên', 'An Giang', '392 Phạm Cự Lượng, Mỹ Quý, TP. Long Xuyên', TRUE, TRUE),
  ('Bến xe Sóc Trăng', 'Sóc Trăng', '38 Lê Duẩn, Phường 3, TP. Sóc Trăng', TRUE, TRUE),
  ('Bến xe Bạc Liêu', 'Bạc Liêu', 'QL1A, Phường 7, TP. Bạc Liêu', TRUE, TRUE),
  ('Bến xe Cà Mau', 'Cà Mau', 'QL1A, Lý Văn Lâm, TP. Cà Mau', TRUE, TRUE),
  ('Trạm Trung Chuyển Cũ Quận 5', 'TP. Hồ Chí Minh', '272 Đề Thám, Quận 1/Quận 5, TP.HCM (Ngưng khai thác)', FALSE, FALSE),
  ('Bến xe Cũ Bảo Lộc', 'Lâm Đồng', '05 Quốc Lộ 20, TP. Bảo Lộc (Đang bảo trì hạ tầng)', FALSE, FALSE)
) AS v(name, province, address, is_main_station, is_active)
WHERE NOT EXISTS (SELECT 1 FROM stations s WHERE LOWER(s.name) = LOWER(v.name));

-- ============================================================================
-- 3. ROUTES (+30 tuyến đường -> tổng 62 tuyến, có 2 tuyến tạm ngưng)
-- ============================================================================
INSERT INTO routes (name, origin_province, destination_province, distance_km, duration_hours, base_price, description, is_active)
SELECT v.name, v.origin_province, v.destination_province, v.distance_km, v.duration_hours, v.base_price, v.description, v.is_active
FROM (VALUES
  ('TP. Hồ Chí Minh - Buôn Ma Thuột', 'TP. Hồ Chí Minh', 'Đắk Lắk', 350, 7.5, 310000, 'Tuyến QL14 qua Bình Phước - Đắk Nông - Buôn Ma Thuột, xe Limousine giường phòng chạy đêm & ngày.', TRUE),
  ('Buôn Ma Thuột - TP. Hồ Chí Minh', 'Đắk Lắk', 'TP. Hồ Chí Minh', 350, 7.5, 310000, 'Tuyến chiều về Buôn Ma Thuột đi Bến xe Miền Đông Mới TP.HCM.', TRUE),
  ('TP. Hồ Chí Minh - Pleiku', 'TP. Hồ Chí Minh', 'Gia Lai', 515, 10.5, 420000, 'Tuyến đường dài Tây Nguyên cao cấp, phục vụ wifi, nước suối và chăn gối sạch.', TRUE),
  ('Pleiku - TP. Hồ Chí Minh', 'Gia Lai', 'TP. Hồ Chí Minh', 515, 10.5, 420000, 'Tuyến chiều về Pleiku đi TP. Hồ Chí Minh chạy đêm êm ái.', TRUE),
  ('TP. Hồ Chí Minh - Tuy Hòa', 'TP. Hồ Chí Minh', 'Phú Yên', 540, 10.0, 410000, 'Tuyến cao tốc Nam Trung Bộ đến TP. Tuy Hòa (Phú Yên).', TRUE),
  ('Tuy Hòa - TP. Hồ Chí Minh', 'Phú Yên', 'TP. Hồ Chí Minh', 540, 10.0, 410000, 'Tuyến chiều về Tuy Hòa (Phú Yên) đi TP. Hồ Chí Minh.', TRUE),
  ('TP. Hồ Chí Minh - Quy Nhơn', 'TP. Hồ Chí Minh', 'Bình Định', 640, 12.0, 460000, 'Tuyến đường dài TP.HCM - Quy Nhơn xe giường nằm đôi VIP.', TRUE),
  ('Quy Nhơn - TP. Hồ Chí Minh', 'Bình Định', 'TP. Hồ Chí Minh', 640, 12.0, 460000, 'Tuyến chiều về Quy Nhơn đi Bến xe Miền Đông Mới TP.HCM.', TRUE),
  ('TP. Hồ Chí Minh - Phan Rang', 'TP. Hồ Chí Minh', 'Ninh Thuận', 340, 6.0, 270000, 'Chạy cao tốc Dầu Giây - Vĩnh Hảo rút ngắn hành trình đi Ninh Thuận.', TRUE),
  ('Phan Rang - TP. Hồ Chí Minh', 'Ninh Thuận', 'TP. Hồ Chí Minh', 340, 6.0, 270000, 'Tuyến chiều về Phan Rang - Tháp Chàm đi TP.HCM.', TRUE),
  ('TP. Hồ Chí Minh - Cà Mau', 'TP. Hồ Chí Minh', 'Cà Mau', 305, 7.0, 260000, 'Tuyến cao tốc Mỹ Thuận - Cần Thơ đi cực Nam Tổ quốc Cà Mau.', TRUE),
  ('Cà Mau - TP. Hồ Chí Minh', 'Cà Mau', 'TP. Hồ Chí Minh', 305, 7.0, 260000, 'Tuyến chiều về Bến xe Cà Mau đi Bến xe Miền Tây TP.HCM.', TRUE),
  ('TP. Hồ Chí Minh - Rạch Giá', 'TP. Hồ Chí Minh', 'Kiên Giang', 245, 5.5, 220000, 'Tuyến kết nối bến tàu đi Phú Quốc tại TP. Rạch Giá.', TRUE),
  ('Rạch Giá - TP. Hồ Chí Minh', 'Kiên Giang', 'TP. Hồ Chí Minh', 245, 5.5, 220000, 'Tuyến chiều về Rạch Giá đi Bến xe Miền Tây TP.HCM.', TRUE),
  ('TP. Hồ Chí Minh - Châu Đốc', 'TP. Hồ Chí Minh', 'An Giang', 240, 5.5, 210000, 'Tuyến du lịch hành hương Miếu Bà Chúa Xứ Châu Đốc.', TRUE),
  ('TP. Hồ Chí Minh - Long Xuyên', 'TP. Hồ Chí Minh', 'An Giang', 190, 4.5, 180000, 'Tuyến cao tốc Trung Lương - Mỹ Thuận đi TP. Long Xuyên.', TRUE),
  ('TP. Hồ Chí Minh - Bạc Liêu', 'TP. Hồ Chí Minh', 'Bạc Liêu', 275, 6.0, 230000, 'Tuyến xe giường nằm cao cấp TP.HCM - Bạc Liêu.', TRUE),
  ('TP. Hồ Chí Minh - Sóc Trăng', 'TP. Hồ Chí Minh', 'Sóc Trăng', 225, 5.0, 200000, 'Tuyến TP.HCM - Sóc Trăng khởi hành liên tục trong ngày.', TRUE),
  ('TP. Hồ Chí Minh - Bến Tre', 'TP. Hồ Chí Minh', 'Bến Tre', 88, 2.0, 110000, 'Tuyến Limousine 9 chỗ & ghế ngồi cao tốc đi TP. Bến Tre.', TRUE),
  ('TP. Hồ Chí Minh - Mỹ Tho', 'TP. Hồ Chí Minh', 'Tiền Giang', 72, 1.5, 95000, 'Tuyến ngắn TP.HCM - Mỹ Tho khởi hành mỗi giờ.', TRUE),
  ('Hà Nội - Thanh Hóa', 'Hà Nội', 'Thanh Hóa', 160, 3.0, 160000, 'Tuyến cao tốc Pháp Vân - Cầu Giẽ - Mai Sơn đi Thanh Hóa.', TRUE),
  ('Hà Nội - Vinh', 'Hà Nội', 'Nghệ An', 300, 5.5, 280000, 'Tuyến cao tốc Bắc Nam Hà Nội - Bến xe Bắc Vinh.', TRUE),
  ('Vinh - Hà Nội', 'Nghệ An', 'Hà Nội', 300, 5.5, 280000, 'Tuyến chiều về Bến xe Bắc Vinh đi Nước Ngầm Hà Nội.', TRUE),
  ('Hà Nội - Huế', 'Hà Nội', 'Thừa Thiên Huế', 660, 12.5, 480000, 'Tuyến giường nằm cabin đôi Hà Nội - Cố đô Huế.', TRUE),
  ('Hà Nội - Đà Nẵng', 'Hà Nội', 'Đà Nẵng', 765, 14.0, 520000, 'Tuyến xuyên Việt Bắc - Trung xe giường nằm cao cấp 2 tầng.', TRUE),
  ('Hà Nội - Hải Phòng', 'Hà Nội', 'Hải Phòng', 120, 2.0, 140000, 'Tuyến cao tốc 5B Hà Nội - Hải Phòng bằng Limousine VIP.', TRUE),
  ('Đà Nẵng - Nha Trang', 'Đà Nẵng', 'Khánh Hòa', 525, 10.0, 390000, 'Tuyến duyên hải miền Trung Đà Nẵng - Nha Trang.', TRUE),
  ('Cần Thơ - Cà Mau', 'Cần Thơ', 'Cà Mau', 150, 3.5, 140000, 'Tuyến nội vùng Đồng bằng Sông Cửu Long Cần Thơ - Cà Mau.', TRUE),
  ('TP. Hồ Chí Minh - Cao Lãnh (Tạm ngưng)', 'TP. Hồ Chí Minh', 'Đồng Tháp', 155, 3.5, 150000, 'Tuyến đang điều chỉnh lịch chạy và bến đỗ.', FALSE),
  ('Hà Nội - Điện Biên (Tạm ngưng mùa mưa)', 'Hà Nội', 'Điện Biên', 460, 11.0, 420000, 'Tuyến tạm ngưng bảo trì lộ trình Tây Bắc.', FALSE)
) AS v(name, origin_province, destination_province, distance_km, duration_hours, base_price, description, is_active)
WHERE NOT EXISTS (SELECT 1 FROM routes r WHERE LOWER(r.name) = LOWER(v.name));

-- ============================================================================
-- 4. SEAT LAYOUTS (+4 sơ đồ -> tổng 8 sơ đồ 1 tầng & 2 tầng chuẩn JSONB)
-- ============================================================================
INSERT INTO seat_layouts (name, total_seats, total_floors, rows_per_floor, cols_per_floor, seat_map_json)
SELECT v.name, v.total_seats, v.total_floors, v.rows_per_floor, v.cols_per_floor, v.seat_map_json::jsonb
FROM (VALUES
  ('Limousine DCar 9 Chỗ VIP', 9, 1, 3, 3,
   '{"floor1":["A01","A02","A03","A04","A05","A06","A07","A08","A09"],"floor2":[]}'),
  ('Ghế Ngồi 29 Chỗ Tiêu Chuẩn', 29, 1, 8, 4,
   '{"floor1":["A01","A02","A03","A04","A05","A06","A07","A08","A09","A10","A11","A12","A13","A14","A15","A16","A17","A18","A19","A20","A21","A22","A23","A24","A25","A26","A27","A28","A29"],"floor2":[]}'),
  ('Cabin Đôi 24 Phòng VIP', 24, 2, 6, 2,
   '{"floor1":["A01","A02","A03","A04","A05","A06","A07","A08","A09","A10","A11","A12"],"floor2":["B01","B02","B03","B04","B05","B06","B07","B08","B09","B10","B11","B12"]}'),
  ('Giường Nằm 40 Chỗ Cao Cấp', 40, 2, 7, 3,
   '{"floor1":["A01","A02","A03","A04","A05","A06","A07","A08","A09","A10","A11","A12","A13","A14","A15","A16","A17","A18","A19","A20"],"floor2":["B01","B02","B03","B04","B05","B06","B07","B08","B09","B10","B11","B12","B13","B14","B15","B16","B17","B18","B19","B20"]}')
) AS v(name, total_seats, total_floors, rows_per_floor, cols_per_floor, seat_map_json)
WHERE NOT EXISTS (SELECT 1 FROM seat_layouts sl WHERE LOWER(sl.name) = LOWER(v.name));

-- ============================================================================
-- 5. BUSES (+12 xe khách -> tổng 24 xe: 21 active + 3 maintenance)
-- ============================================================================
INSERT INTO buses (license_plate, seat_layout_id, bus_type, amenities, status)
SELECT v.license_plate,
       (SELECT id FROM seat_layouts WHERE LOWER(name) = LOWER(v.layout_name) ORDER BY id ASC LIMIT 1),
       v.bus_type, v.amenities, v.status
FROM (VALUES
  ('51B-701.09', 'Limousine DCar 9 Chỗ VIP', 'Limousine 9 Chỗ VIP', 'Ghế massage Boeing, Wifi 5G, TV 32 inch, Sạc không dây, Nước suối', 'active'),
  ('51B-702.24', 'Cabin Đôi 24 Phòng VIP', 'Cabin Đôi 24 Phòng', 'Rèm riêng tư, Màn hình LCD, Tai nghe, Sạc Type-C, Chăn gối cao cấp', 'active'),
  ('51B-703.40', 'Giường Nằm 40 Chỗ Cao Cấp', 'Giường Nằm 40 Chỗ', 'Wifi, Điều hòa 2 chiều, Đèn đọc sách, Cổng sạc USB, Nước suối', 'active'),
  ('51B-704.29', 'Ghế Ngồi 29 Chỗ Tiêu Chuẩn', 'Ghế Ngồi 29 Chỗ', 'Điều hòa mát sâu, Ghế ngả êm, Nước suối, Khăn lạnh', 'active'),
  ('29B-801.24', 'Cabin Đôi 24 Phòng VIP', 'Cabin Đôi 24 Phòng', 'Wifi 5G, Màn hình giải trí, Đèn ngủ ấm, Chăn ga kháng khuẩn', 'active'),
  ('29B-802.40', 'Giường Nằm 40 Chỗ Cao Cấp', 'Giường Nằm 40 Chỗ', 'Wifi, Cổng sạc USB, Chăn đắp, Nước suối miễn phí', 'active'),
  ('43B-901.24', 'Cabin Đôi 24 Phòng VIP', 'Cabin Đôi 24 Phòng', 'Rèm cách âm, Ghế nâng hạ điện, Cổng Type-C, Khăn lạnh', 'active'),
  ('43B-902.29', 'Ghế Ngồi 29 Chỗ Tiêu Chuẩn', 'Ghế Ngồi 29 Chỗ', 'Wifi, Điều hòa, Khoang hành lý rộng, Nước suối', 'active'),
  ('65B-301.09', 'Limousine DCar 9 Chỗ VIP', 'Limousine 9 Chỗ VIP', 'Ghế thương gia xoay 180 độ, Wifi 5G, Sạc USB-C, Khăn lạnh', 'active'),
  ('65B-302.40', 'Giường Nằm 40 Chỗ Cao Cấp', 'Giường Nằm 40 Chỗ', 'Wifi, Điều hòa, Đèn đọc sách, Nước uống đóng chai', 'active'),
  ('49B-112.24', 'Cabin Đôi 24 Phòng VIP', 'Cabin Đôi 24 Phòng', 'Đang bảo dưỡng định kỳ hệ thống phanh & điều hòa', 'maintenance'),
  ('79B-225.29', 'Ghế Ngồi 29 Chỗ Tiêu Chuẩn', 'Ghế Ngồi 29 Chỗ', 'Đang bảo trì lốp và đăng kiểm định kỳ', 'maintenance')
) AS v(license_plate, layout_name, bus_type, amenities, status)
ON CONFLICT (license_plate) DO NOTHING;

-- ============================================================================
-- 6. ARTICLES (+8 bài viết -> tổng 16 bài: đủ 4 chuyên mục + 2 bài nháp)
-- ============================================================================
INSERT INTO articles (title, slug, category, summary, content, is_published)
VALUES
('Khai trương đội xe Cabin Đôi 24 Phòng VIP tuyến TP.HCM - Đà Lạt & Buôn Ma Thuột',
 'khai-truong-cabin-doi-24-phong-vip', 'news',
 'BusTicket chính thức đưa vào vận hành 6 xe Cabin Đôi 24 phòng riêng tư thế hệ mới với rèm che cách âm và sạc Type-C.',
 'Từ tháng này, BusTicket bổ sung đội xe Cabin Đôi 24 phòng VIP trên các tuyến cao tốc trọng điểm TP.HCM - Đà Lạt, TP.HCM - Buôn Ma Thuột và Hà Nội - Đà Nẵng. Mỗi khoang được trang bị màn hình giải trí riêng, đèn đọc sách dịu mắt và chăn gối khử khuẩn sau mỗi chuyến.',
 TRUE),
('Mở rộng mạng lưới 60+ tuyến liên tỉnh phủ khắp 3 miền Bắc - Trung - Nam',
 'mo-rong-mang-luoi-60-tuyen-lien-tinh', 'news',
 'Hành khách có thể đặt vé trực tuyến dễ dàng tới hơn 30 tỉnh thành từ Sa Pa, Hà Nội, Huế, Đà Nẵng đến Cà Mau.',
 'Hệ thống BusTicket đã kết nối hơn 60 tuyến xe khách chất lượng cao với điểm đón/trả minh bạch tại các bến xe trung tâm và văn phòng nội thành. Toàn bộ lịch chạy hiển thị số ghế trống thời gian thực qua công nghệ AJAX.',
 TRUE),
('Ưu đãi Thứ 4 Vui Vẻ: Giảm ngay 20% vé Limousine 9 Chỗ tuyến Miền Tây',
 'uu-dai-thu-4-giam-20-limousine-mien-tay', 'promotion',
 'Áp dụng cho hành khách đặt vé trực tuyến các tuyến TP.HCM - Bến Tre, Mỹ Tho, Cần Thơ, Cà Mau vào thứ 4 hàng tuần.',
 'Chương trình ưu đãi đặc biệt dành cho khách đặt vé sớm qua website BusTicket. Vé đã mua vẫn áp dụng đầy đủ chính sách nhận mã QR qua Email và hủy vé hoàn tiền 100% trước giờ khởi hành từ 24 giờ trở lên.',
 TRUE),
('Combo Du Lịch Biển Đảo: Đặt vé khứ hồi Nha Trang - Quy Nhơn - Phú Quốc tiết kiệm 15%',
 'combo-du-lich-bien-dao-tiet-kiem-15', 'promotion',
 'Hỗ trợ đặt trước đến 14 ngày, chọn ghế 2 tầng yêu thích và giữ chỗ độc quyền 10 phút khi thanh toán.',
 'Khám phá mùa du lịch biển đảo Việt Nam với chi phí tối ưu. Hành khách không cần đăng ký tài khoản (Guest Checkout) vẫn có thể đặt vé nhanh chóng và tra cứu mã vé trực tuyến bất kỳ lúc nào.',
 TRUE),
('Chính sách vận chuyển hành lý & Quy định mang theo vật nuôi trên xe',
 'chinh-sach-hanh-ly-va-vat-nuoi', 'policy',
 'Mỗi hành khách được miễn phí 20kg hành lý ký gửi và 01 kiện hành lý xách tay gọn nhẹ dưới 7kg.',
 '1. Hành lý ký gửi: Miễn phí tối đa 20kg/khách. Không vận chuyển hàng cấm, chất dễ cháy nổ hoặc thực phẩm nặng mùi chưa đóng thùng xốp kín.\n2. Hành lý thất lạc: Liên hệ tổng đài 1900 6067 kèm mã đặt chỗ (BT...) để được hỗ trợ tra soát ngay trong 24 giờ.',
 TRUE),
('Quy trình xuất trình vé điện tử QR và soát vé check-in tại bến',
 'quy-trinh-soat-ve-qr-tai-ben', 'faq',
 'Hướng dẫn hành khách chuẩn bị mã QR trên điện thoại và có mặt tại điểm đón trước 15 phút.',
 'Sau khi thanh toán thành công, hệ thống tự động gửi Email Vé điện tử chứa mã QR định danh. Khi ra bến, bạn chỉ cần mở email hoặc tra cứu tại mục "Tra cứu vé" bằng mã đặt chỗ để nhân viên soát vé xác nhận check-in nhanh trong 5 giây.',
 TRUE),
('[Bản nháp] Kế hoạch tăng cường 50 chuyến xe dịp Lễ Tết 2027',
 'nhap-ke-hoach-tang-cuong-tet-2027', 'news',
 'Tài liệu nội bộ chờ duyệt xuất bản về lịch mở bán vé đợt cao điểm.',
 'Bản thảo nội bộ chuẩn bị cho đợt mở bán vé lễ sắp tới, chưa công khai trên trang Tin tức khách hàng.',
 FALSE),
('[Bản nháp] Chương trình tích điểm thành viên BusTicket Rewards',
 'nhap-chuong-trinh-tich-diem-rewards', 'promotion',
 'Dự thảo chính sách hạng thẻ Bạc - Vàng - Kim Cương cho khách hàng thân thiết.',
 'Nội dung khuyến mãi dự kiến triển khai quý tới, lưu ở trạng thái nháp để Admin kiểm duyệt trước khi đăng.',
 FALSE)
ON CONFLICT (slug) DO NOTHING;

-- ============================================================================
-- 7. TRIPS (+76 chuyến -> tổng ~140 chuyến phủ đủ 5 trạng thái & 3 tháng!)
-- ============================================================================
INSERT INTO trips (route_id, bus_id, departure_time, arrival_time, ticket_price, status)
SELECT r.id, b.id, v.dep_time, v.dep_time + (r.duration_hours * INTERVAL '1 hour'), v.price, v.status
FROM (VALUES
  -- A. Chuyến LỊCH SỬ THÁNG -2 (-65d đến -45d, status = 'completed') cho Dashboard theo tháng
  ('TP. Hồ Chí Minh - Đà Lạt',       '51B-702.24', CURRENT_DATE - INTERVAL '65 days' + INTERVAL '21 hours', 360000, 'completed'),
  ('TP. Hồ Chí Minh - Nha Trang',    '51B-289.02', CURRENT_DATE - INTERVAL '62 days' + INTERVAL '20 hours', 430000, 'completed'),
  ('TP. Hồ Chí Minh - Buôn Ma Thuột','51B-703.40', CURRENT_DATE - INTERVAL '58 days' + INTERVAL '20 hours', 310000, 'completed'),
  ('TP. Hồ Chí Minh - Cà Mau',       '65B-302.40', CURRENT_DATE - INTERVAL '55 days' + INTERVAL '21 hours', 260000, 'completed'),
  ('Hà Nội - Đà Nẵng',               '29B-801.24', CURRENT_DATE - INTERVAL '52 days' + INTERVAL '18 hours', 520000, 'completed'),
  ('Hà Nội - Sa Pa',                 '29B-610.22', CURRENT_DATE - INTERVAL '48 days' + INTERVAL '22 hours', 350000, 'completed'),
  ('TP. Hồ Chí Minh - Quy Nhơn',     '51B-702.24', CURRENT_DATE - INTERVAL '46 days' + INTERVAL '19 hours', 460000, 'completed'),
  ('Đà Nẵng - Huế',                  '43B-902.29', CURRENT_DATE - INTERVAL '45 days' + INTERVAL '08 hours', 120000, 'completed'),

  -- B. Chuyến LỊCH SỬ THÁNG -1 (-38d đến -18d, status = 'completed') cho Dashboard theo tháng
  ('TP. Hồ Chí Minh - Đà Lạt',       '51B-289.01', CURRENT_DATE - INTERVAL '38 days' + INTERVAL '22 hours', 350000, 'completed'),
  ('TP. Hồ Chí Minh - Nha Trang',    '51B-702.24', CURRENT_DATE - INTERVAL '36 days' + INTERVAL '21 hours', 440000, 'completed'),
  ('TP. Hồ Chí Minh - Buôn Ma Thuột','51B-703.40', CURRENT_DATE - INTERVAL '33 days' + INTERVAL '20 hours', 310000, 'completed'),
  ('TP. Hồ Chí Minh - Pleiku',       '51B-702.24', CURRENT_DATE - INTERVAL '30 days' + INTERVAL '19 hours', 420000, 'completed'),
  ('TP. Hồ Chí Minh - Cần Thơ',      '65B-301.09', CURRENT_DATE - INTERVAL '28 days' + INTERVAL '07 hours', 210000, 'completed'),
  ('TP. Hồ Chí Minh - Cà Mau',       '65B-302.40', CURRENT_DATE - INTERVAL '26 days' + INTERVAL '21 hours', 260000, 'completed'),
  ('Hà Nội - Vinh',                  '29B-802.40', CURRENT_DATE - INTERVAL '24 days' + INTERVAL '08 hours', 280000, 'completed'),
  ('Hà Nội - Hải Phòng',             '29B-610.22', CURRENT_DATE - INTERVAL '22 days' + INTERVAL '09 hours', 150000, 'completed'),
  ('Đà Nẵng - Nha Trang',            '43B-901.24', CURRENT_DATE - INTERVAL '20 days' + INTERVAL '20 hours', 390000, 'completed'),
  ('TP. Hồ Chí Minh - Phan Rang',    '51B-340.15', CURRENT_DATE - INTERVAL '18 days' + INTERVAL '07 hours', 270000, 'completed'),

  -- C. Chuyến ĐANG CHẠY (status = 'departed' — phủ đủ 5/5 trạng thái vòng đời!)
  ('TP. Hồ Chí Minh - Đà Lạt',       '51B-702.24', date_trunc('minute', NOW() - INTERVAL '2 hours'), 360000, 'departed'),
  ('TP. Hồ Chí Minh - Nha Trang',    '51B-703.40', date_trunc('minute', NOW() - INTERVAL '1 hour 30 minutes'), 410000, 'departed'),
  ('Hà Nội - Sa Pa',                 '29B-801.24', date_trunc('minute', NOW() - INTERVAL '2 hours 15 minutes'), 360000, 'departed'),

  -- D. Chuyến NHÁP (draft) & HỦY (cancelled) để Admin test vòng đời chuyến
  ('TP. Hồ Chí Minh - Pleiku',       '51B-703.40', CURRENT_DATE + INTERVAL '8 days 19 hours', 420000, 'draft'),
  ('Hà Nội - Huế',                   '29B-801.24', CURRENT_DATE + INTERVAL '9 days 18 hours', 480000, 'draft'),
  ('Đà Nẵng - Nha Trang',            '43B-901.24', CURRENT_DATE + INTERVAL '10 days 20 hours', 390000, 'draft'),
  ('TP. Hồ Chí Minh - Tuy Hòa',      '51B-340.12', CURRENT_DATE + INTERVAL '4 days 19 hours', 410000, 'cancelled'),
  ('Hà Nội - Đà Nẵng',               '29B-802.40', CURRENT_DATE + INTERVAL '5 days 18 hours', 520000, 'cancelled'),

  -- E. Chuyến CẬN GIỜ (< 24h, active) để test chặn hủy vé < 24h & đặt gấp
  ('TP. Hồ Chí Minh - Đà Lạt',       '51B-702.24', date_trunc('minute', NOW() + INTERVAL '5 hours'), 360000, 'active'),
  ('TP. Hồ Chí Minh - Vũng Tàu',     '51B-701.09', date_trunc('minute', NOW() + INTERVAL '4 hours'), 190000, 'active'),
  ('TP. Hồ Chí Minh - Cần Thơ',      '65B-301.09', date_trunc('minute', NOW() + INTERVAL '7 hours'), 210000, 'active'),
  ('Hà Nội - Hải Phòng',             '29B-801.24', date_trunc('minute', NOW() + INTERVAL '6 hours'), 150000, 'active'),

  -- F. Chuyến SẮP CHẠY TƯƠNG LAI (+1 ngày đến +10 ngày, active) trải rộng toàn quốc
  ('TP. Hồ Chí Minh - Đà Lạt',       '51B-702.24', CURRENT_DATE + INTERVAL '2 days 21 hours', 360000, 'active'),
  ('TP. Hồ Chí Minh - Đà Lạt',       '51B-703.40', CURRENT_DATE + INTERVAL '3 days 08 hours', 310000, 'active'),
  ('TP. Hồ Chí Minh - Đà Lạt',       '51B-289.01', CURRENT_DATE + INTERVAL '4 days 22 hours', 350000, 'active'),
  ('TP. Hồ Chí Minh - Đà Lạt',       '51B-702.24', CURRENT_DATE + INTERVAL '6 days 21 hours', 360000, 'active'),
  ('TP. Hồ Chí Minh - Nha Trang',    '51B-702.24', CURRENT_DATE + INTERVAL '2 days 20 hours', 440000, 'active'),
  ('TP. Hồ Chí Minh - Nha Trang',    '51B-703.40', CURRENT_DATE + INTERVAL '3 days 21 hours', 390000, 'active'),
  ('TP. Hồ Chí Minh - Nha Trang',    '51B-289.02', CURRENT_DATE + INTERVAL '5 days 20 hours', 430000, 'active'),
  ('TP. Hồ Chí Minh - Buôn Ma Thuột','51B-702.24', CURRENT_DATE + INTERVAL '1 day 20 hours', 320000, 'active'),
  ('TP. Hồ Chí Minh - Buôn Ma Thuột','51B-703.40', CURRENT_DATE + INTERVAL '2 days 07 hours', 300000, 'active'),
  ('Buôn Ma Thuột - TP. Hồ Chí Minh','51B-702.24', CURRENT_DATE + INTERVAL '2 days 20 hours', 320000, 'active'),
  ('TP. Hồ Chí Minh - Pleiku',       '51B-702.24', CURRENT_DATE + INTERVAL '2 days 19 hours', 430000, 'active'),
  ('Pleiku - TP. Hồ Chí Minh',       '51B-703.40', CURRENT_DATE + INTERVAL '3 days 19 hours', 420000, 'active'),
  ('TP. Hồ Chí Minh - Tuy Hòa',      '51B-703.40', CURRENT_DATE + INTERVAL '2 days 19 hours 30 minutes', 410000, 'active'),
  ('Tuy Hòa - TP. Hồ Chí Minh',      '51B-703.40', CURRENT_DATE + INTERVAL '3 days 19 hours 30 minutes', 410000, 'active'),
  ('TP. Hồ Chí Minh - Quy Nhơn',     '51B-702.24', CURRENT_DATE + INTERVAL '3 days 18 hours 30 minutes', 470000, 'active'),
  ('Quy Nhơn - TP. Hồ Chí Minh',     '51B-702.24', CURRENT_DATE + INTERVAL '4 days 18 hours 30 minutes', 470000, 'active'),
  ('TP. Hồ Chí Minh - Phan Rang',    '51B-704.29', CURRENT_DATE + INTERVAL '2 days 07 hours 30 minutes', 260000, 'active'),
  ('Phan Rang - TP. Hồ Chí Minh',    '51B-704.29', CURRENT_DATE + INTERVAL '3 days 07 hours 30 minutes', 260000, 'active'),
  ('TP. Hồ Chí Minh - Cà Mau',       '65B-302.40', CURRENT_DATE + INTERVAL '1 day 21 hours', 260000, 'active'),
  ('TP. Hồ Chí Minh - Cà Mau',       '65B-302.40', CURRENT_DATE + INTERVAL '3 days 21 hours', 260000, 'active'),
  ('Cà Mau - TP. Hồ Chí Minh',       '65B-302.40', CURRENT_DATE + INTERVAL '2 days 21 hours', 260000, 'active'),
  ('TP. Hồ Chí Minh - Rạch Giá',     '65B-302.40', CURRENT_DATE + INTERVAL '2 days 08 hours', 220000, 'active'),
  ('Rạch Giá - TP. Hồ Chí Minh',     '65B-302.40', CURRENT_DATE + INTERVAL '3 days 08 hours', 220000, 'active'),
  ('TP. Hồ Chí Minh - Châu Đốc',     '51B-704.29', CURRENT_DATE + INTERVAL '2 days 06 hours 30 minutes', 210000, 'active'),
  ('TP. Hồ Chí Minh - Long Xuyên',   '51B-704.29', CURRENT_DATE + INTERVAL '2 days 09 hours', 180000, 'active'),
  ('TP. Hồ Chí Minh - Bạc Liêu',     '65B-302.40', CURRENT_DATE + INTERVAL '2 days 20 hours 30 minutes', 230000, 'active'),
  ('TP. Hồ Chí Minh - Sóc Trăng',    '65B-302.40', CURRENT_DATE + INTERVAL '2 days 10 hours', 200000, 'active'),
  ('TP. Hồ Chí Minh - Bến Tre',      '51B-701.09', CURRENT_DATE + INTERVAL '2 days 07 hours', 130000, 'active'),
  ('TP. Hồ Chí Minh - Bến Tre',      '65B-301.09', CURRENT_DATE + INTERVAL '2 days 14 hours', 130000, 'active'),
  ('TP. Hồ Chí Minh - Mỹ Tho',       '51B-701.09', CURRENT_DATE + INTERVAL '2 days 08 hours 30 minutes', 110000, 'active'),
  ('TP. Hồ Chí Minh - Vũng Tàu',     '51B-701.09', CURRENT_DATE + INTERVAL '2 days 09 hours', 190000, 'active'),
  ('TP. Hồ Chí Minh - Phan Thiết',   '51B-704.29', CURRENT_DATE + INTERVAL '2 days 08 hours', 220000, 'active'),
  ('Hà Nội - Thanh Hóa',             '29B-802.40', CURRENT_DATE + INTERVAL '2 days 07 hours', 160000, 'active'),
  ('Hà Nội - Vinh',                  '29B-802.40', CURRENT_DATE + INTERVAL '2 days 21 hours', 280000, 'active'),
  ('Vinh - Hà Nội',                  '29B-802.40', CURRENT_DATE + INTERVAL '3 days 21 hours', 280000, 'active'),
  ('Hà Nội - Huế',                   '29B-801.24', CURRENT_DATE + INTERVAL '2 days 18 hours', 490000, 'active'),
  ('Hà Nội - Đà Nẵng',               '29B-801.24', CURRENT_DATE + INTERVAL '2 days 17 hours 30 minutes', 530000, 'active'),
  ('Hà Nội - Đà Nẵng',               '29B-802.40', CURRENT_DATE + INTERVAL '4 days 18 hours', 500000, 'active'),
  ('Hà Nội - Hải Phòng',             '29B-801.24', CURRENT_DATE + INTERVAL '2 days 08 hours', 150000, 'active'),
  ('Hà Nội - Sa Pa',                 '29B-801.24', CURRENT_DATE + INTERVAL '3 days 22 hours', 360000, 'active'),
  ('Đà Nẵng - Nha Trang',            '43B-901.24', CURRENT_DATE + INTERVAL '2 days 19 hours 30 minutes', 400000, 'active'),
  ('Đà Nẵng - Huế',                  '43B-902.29', CURRENT_DATE + INTERVAL '2 days 08 hours 30 minutes', 120000, 'active'),
  ('Cần Thơ - Cà Mau',               '65B-301.09', CURRENT_DATE + INTERVAL '2 days 09 hours', 150000, 'active'),
  ('TP. Hồ Chí Minh - Cần Thơ',      '65B-301.09', CURRENT_DATE + INTERVAL '3 days 07 hours 30 minutes', 210000, 'active'),
  ('Cần Thơ - TP. Hồ Chí Minh',      '65B-301.09', CURRENT_DATE + INTERVAL '3 days 14 hours', 210000, 'active'),
  ('Đà Lạt - TP. Hồ Chí Minh',       '51B-702.24', CURRENT_DATE + INTERVAL '3 days 22 hours', 360000, 'active')
) AS v(route_name, license_plate, dep_time, price, status)
JOIN routes r ON LOWER(r.name) = LOWER(v.route_name)
JOIN buses b ON b.license_plate = v.license_plate
WHERE NOT EXISTS (
  SELECT 1 FROM trips t
  WHERE t.route_id = r.id AND t.bus_id = b.id AND t.departure_time = v.dep_time
);

-- ============================================================================
-- 8. TRIP STOPS — Tự động đảm bảo 100% chuyến xe có đầy đủ Điểm đón & Điểm trả
-- ============================================================================
-- Bổ sung điểm đón/trả phụ cho các tuyến trọng điểm TP.HCM - Đà Lạt & TP.HCM - Nha Trang
INSERT INTO trip_stops (trip_id, station_id, stop_type, stop_time, stop_order)
SELECT t.id, st.id, m.stop_type, t.departure_time + m.offset_iv, m.stop_order
FROM trips t
JOIN routes r ON r.id = t.route_id
JOIN (VALUES
  ('TP. Hồ Chí Minh - Đà Lạt', 'VP Hàng Xanh', 'pickup', INTERVAL '-25 minutes', 1),
  ('TP. Hồ Chí Minh - Đà Lạt', 'Bến xe Miền Đông Mới', 'pickup', INTERVAL '0 minutes', 2),
  ('TP. Hồ Chí Minh - Đà Lạt', 'VP Bảo Lộc', 'dropoff', INTERVAL '4 hours', 1),
  ('TP. Hồ Chí Minh - Đà Lạt', 'Bến xe Liên tỉnh Đà Lạt', 'dropoff', INTERVAL '6 hours 30 minutes', 2),
  ('TP. Hồ Chí Minh - Nha Trang', 'VP Hàng Xanh', 'pickup', INTERVAL '-25 minutes', 1),
  ('TP. Hồ Chí Minh - Nha Trang', 'Bến xe Miền Đông Mới', 'pickup', INTERVAL '0 minutes', 2),
  ('TP. Hồ Chí Minh - Nha Trang', 'Bến xe Phía Nam Nha Trang', 'dropoff', INTERVAL '8 hours', 1),
  ('TP. Hồ Chí Minh - Phan Thiết', 'VP Hàng Xanh', 'pickup', INTERVAL '-20 minutes', 1),
  ('TP. Hồ Chí Minh - Phan Thiết', 'Bến xe Miền Đông Mới', 'pickup', INTERVAL '0 minutes', 2),
  ('TP. Hồ Chí Minh - Phan Thiết', 'Bến xe Phan Thiết', 'dropoff', INTERVAL '3 hours', 1),
  ('TP. Hồ Chí Minh - Phan Thiết', 'VP Mũi Né', 'dropoff', INTERVAL '3 hours 30 minutes', 2),
  ('TP. Hồ Chí Minh - Vũng Tàu', 'Bến xe Miền Đông Mới', 'pickup', INTERVAL '0 minutes', 1),
  ('TP. Hồ Chí Minh - Vũng Tàu', 'VP Long Hải', 'dropoff', INTERVAL '2 hours', 1),
  ('TP. Hồ Chí Minh - Vũng Tàu', 'Bến xe Vũng Tàu', 'dropoff', INTERVAL '2 hours 30 minutes', 2)
) AS m(route_name, station_name, stop_type, offset_iv, stop_order)
  ON LOWER(r.name) = LOWER(m.route_name)
JOIN stations st ON LOWER(st.name) = LOWER(m.station_name)
WHERE NOT EXISTS (
  SELECT 1 FROM trip_stops ts
  WHERE ts.trip_id = t.id AND ts.station_id = st.id AND ts.stop_type = m.stop_type
);

-- Tự động gắn ít nhất 1 pickup (theo origin_province) cho mọi chuyến chưa có pickup
INSERT INTO trip_stops (trip_id, station_id, stop_type, stop_time, stop_order)
SELECT t.id, st.id, 'pickup', t.departure_time, 1
FROM trips t
JOIN routes r ON r.id = t.route_id
JOIN LATERAL (
  SELECT s.id
  FROM stations s
  WHERE s.is_active = TRUE AND LOWER(s.province) = LOWER(r.origin_province)
  ORDER BY s.is_main_station DESC, s.id ASC
  LIMIT 1
) st ON TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM trip_stops ts WHERE ts.trip_id = t.id AND ts.stop_type = 'pickup'
);

-- Tự động gắn ít nhất 1 dropoff (theo destination_province) cho mọi chuyến chưa có dropoff
INSERT INTO trip_stops (trip_id, station_id, stop_type, stop_time, stop_order)
SELECT t.id, st.id, 'dropoff', t.arrival_time, 1
FROM trips t
JOIN routes r ON r.id = t.route_id
JOIN LATERAL (
  SELECT s.id
  FROM stations s
  WHERE s.is_active = TRUE AND LOWER(s.province) = LOWER(r.destination_province)
  ORDER BY s.is_main_station DESC, s.id ASC
  LIMIT 1
) st ON TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM trip_stops ts WHERE ts.trip_id = t.id AND ts.stop_type = 'dropoff'
);

-- ============================================================================
-- 9 & 10. BOOKINGS & TICKETS (+50 đơn / +110+ vé — An toàn 100% seat_map_json)
-- Sử dụng khối PL/pgSQL thông minh tự chọn ghế hợp lệ trống theo sơ đồ xe!
-- ============================================================================
DO $$
DECLARE
  rec RECORD;
  v_trip RECORD;
  v_user_id INT;
  v_pickup_id INT;
  v_dropoff_id INT;
  v_seats TEXT[];
  v_seat TEXT;
  v_booking_id INT;
  v_ticket_status TEXT;
  v_hold_exp TIMESTAMP;
  v_refund NUMERIC(12,0);
  v_checked_at TIMESTAMP;
  v_staff_id INT;
BEGIN
  SELECT id INTO v_staff_id FROM users WHERE role = 'staff' ORDER BY id ASC LIMIT 1;

  -- Danh sách 50 đơn mở rộng phủ đủ:
  --  + 18 đơn lịch sử tháng -2 & tháng -1 (Dashboard 3 tháng!)
  --  + 10 đơn Guest Checkout (user_email IS NULL)
  --  + 10 đơn lấp đầy cao (8-12 ghế) cho chuyến trọng điểm +2 ngày TP.HCM - Đà Lạt & Nha Trang
  --  + 3 đơn pending đang giữ ghế 10 phút
  --  + 4 đơn paid < 24h (test chặn hủy) & 5 đơn cancelled/expired
  FOR rec IN
    SELECT * FROM (VALUES
      -- === A. DOANH THU LỊCH SỬ THÁNG -2 (completed) ===
      ('BT2701', 'khoi.nguyen@gmail.com',  'Nguyễn Minh Khôi',     '0911100001', 'khoi.nguyen@gmail.com',  'TP. Hồ Chí Minh - Đà Lạt',        'completed', -65, 3, 'checked_in'),
      ('BT2702', 'han.tran@gmail.com',     'Trần Ngọc Hân',        '0911100002', 'han.tran@gmail.com',     'TP. Hồ Chí Minh - Đà Lạt',        'completed', -65, 2, 'checked_in'),
      ('BT2703', 'khanh.le@gmail.com',     'Lê Quốc Khánh',        '0911100003', 'khanh.le@gmail.com',     'TP. Hồ Chí Minh - Nha Trang',     'completed', -62, 3, 'checked_in'),
      ('BT2704', 'thao.pham@gmail.com',    'Phạm Thanh Thảo',      '0911100004', 'thao.pham@gmail.com',    'TP. Hồ Chí Minh - Nha Trang',     'completed', -62, 2, 'checked_in'),
      ('BT2705', 'bao.hoang@gmail.com',    'Hoàng Gia Bảo',        '0911100005', 'bao.hoang@gmail.com',    'TP. Hồ Chí Minh - Buôn Ma Thuột', 'completed', -58, 4, 'checked_in'),
      ('BT2706', 'duyen.vo@gmail.com',     'Võ Mỹ Duyên',          '0911100006', 'duyen.vo@gmail.com',     'TP. Hồ Chí Minh - Cà Mau',        'completed', -55, 3, 'checked_in'),
      ('BT2707', 'minh.dang@gmail.com',    'Đặng Nhật Minh',       '0911100007', 'minh.dang@gmail.com',    'Hà Nội - Đà Nẵng',                'completed', -52, 2, 'checked_in'),
      ('BT2708', NULL,                     'Nguyễn Thành Long',    '0903112201', 'long.guest@gmail.com',   'Hà Nội - Sa Pa',                  'completed', -48, 2, 'checked_in'),
      ('BT2709', 'nhung.bui@gmail.com',    'Bùi Thị Hồng Nhung',   '0911100008', 'nhung.bui@gmail.com',    'TP. Hồ Chí Minh - Quy Nhơn',      'completed', -46, 3, 'checked_in'),
      ('BT2710', 'tuan.ngo@gmail.com',     'Ngô Anh Tuấn',         '0911100009', 'tuan.ngo@gmail.com',     'Đà Nẵng - Huế',                   'completed', -45, 2, 'cancelled'),

      -- === B. DOANH THU LỊCH SỬ THÁNG -1 (completed) ===
      ('BT2711', 'vy.duong@gmail.com',     'Dương Khánh Vy',       '0911100010', 'vy.duong@gmail.com',     'TP. Hồ Chí Minh - Đà Lạt',        'completed', -38, 4, 'checked_in'),
      ('BT2712', 'phat.huynh@gmail.com',   'Huỳnh Tấn Phát',       '0911100011', 'phat.huynh@gmail.com',   'TP. Hồ Chí Minh - Đà Lạt',        'completed', -38, 3, 'checked_in'),
      ('BT2713', 'tram.lam@gmail.com',     'Lâm Bảo Trâm',         '0911100012', 'tram.lam@gmail.com',     'TP. Hồ Chí Minh - Nha Trang',     'completed', -36, 4, 'checked_in'),
      ('BT2714', NULL,                     'Phạm Minh Triết',      '0903112202', 'triet.guest@gmail.com',  'TP. Hồ Chí Minh - Buôn Ma Thuột', 'completed', -33, 3, 'checked_in'),
      ('BT2715', 'khoi.nguyen@gmail.com',  'Nguyễn Minh Khôi',     '0911100001', 'khoi.nguyen@gmail.com',  'TP. Hồ Chí Minh - Pleiku',        'completed', -30, 2, 'checked_in'),
      ('BT2716', 'han.tran@gmail.com',     'Trần Ngọc Hân',        '0911100002', 'han.tran@gmail.com',     'TP. Hồ Chí Minh - Cần Thơ',       'completed', -28, 2, 'checked_in'),
      ('BT2717', 'khanh.le@gmail.com',     'Lê Quốc Khánh',        '0911100003', 'khanh.le@gmail.com',     'TP. Hồ Chí Minh - Cà Mau',        'completed', -26, 3, 'checked_in'),
      ('BT2718', 'thao.pham@gmail.com',    'Phạm Thanh Thảo',      '0911100004', 'thao.pham@gmail.com',    'Hà Nội - Vinh',                   'completed', -24, 3, 'checked_in'),
      ('BT2719', 'bao.hoang@gmail.com',    'Hoàng Gia Bảo',        '0911100005', 'bao.hoang@gmail.com',    'Hà Nội - Hải Phòng',              'completed', -22, 2, 'checked_in'),
      ('BT2720', 'duyen.vo@gmail.com',     'Võ Mỹ Duyên',          '0911100006', 'duyen.vo@gmail.com',     'Đà Nẵng - Nha Trang',             'completed', -20, 2, 'checked_in'),
      ('BT2721', 'minh.dang@gmail.com',    'Đặng Nhật Minh',       '0911100007', 'minh.dang@gmail.com',    'TP. Hồ Chí Minh - Phan Rang',     'completed', -18, 2, 'cancelled'),

      -- === C. CHUYẾN ĐANG CHẠY (departed) — Đã check-in tại bến ===
      ('BT2722', 'khach1@gmail.com',       'Nguyễn Văn Khách',     '0912345678', 'khach1@gmail.com',       'TP. Hồ Chí Minh - Đà Lạt',        'departed',   0, 2, 'checked_in'),
      ('BT2723', NULL,                     'Trần Hoàng Phúc',      '0903112203', 'phuc.guest@gmail.com',   'TP. Hồ Chí Minh - Nha Trang',     'departed',   0, 2, 'checked_in'),
      ('BT2724', 'nhung.bui@gmail.com',    'Bùi Thị Hồng Nhung',   '0911100008', 'nhung.bui@gmail.com',    'Hà Nội - Sa Pa',                  'departed',   0, 2, 'checked_in'),

      -- === D. CHUYẾN CẬN GIỜ (< 24h) — Test chặn hủy vé < 24h & Staff Check-in ===
      ('BT2725', 'khach1@gmail.com',       'Nguyễn Văn Khách',     '0912345678', 'khach1@gmail.com',       'TP. Hồ Chí Minh - Đà Lạt',        'active',     0, 2, 'paid'),
      ('BT2726', NULL,                     'Lê Thị Bích Ngọc',     '0903112204', 'ngoc.guest@gmail.com',   'TP. Hồ Chí Minh - Vũng Tàu',      'active',     0, 2, 'paid'),
      ('BT2727', 'khach2@gmail.com',       'Trần Thị Hành Khách',  '0987654321', 'khach2@gmail.com',       'TP. Hồ Chí Minh - Cần Thơ',       'active',     0, 1, 'paid'),
      ('BT2728', 'tuan.ngo@gmail.com',     'Ngô Anh Tuấn',         '0911100009', 'tuan.ngo@gmail.com',     'Hà Nội - Hải Phòng',              'active',     0, 2, 'paid'),

      -- === E. CHUYẾN TRỌNG ĐIỂM TƯƠNG LAI (+2 ngày) — Tỉ lệ lấp đầy cao (40-60%) & hủy >= 24h ===
      ('BT2729', 'khach1@gmail.com',       'Nguyễn Văn Khách',     '0912345678', 'khach1@gmail.com',       'TP. Hồ Chí Minh - Đà Lạt',        'active',     2, 3, 'paid'),
      ('BT2730', 'khach2@gmail.com',       'Trần Thị Hành Khách',  '0987654321', 'khach2@gmail.com',       'TP. Hồ Chí Minh - Đà Lạt',        'active',     2, 3, 'paid'),
      ('BT2731', NULL,                     'Vũ Quốc Hưng (Guest)', '0903112205', 'hung.guest@gmail.com',   'TP. Hồ Chí Minh - Đà Lạt',        'active',     2, 2, 'paid'),
      ('BT2732', 'vy.duong@gmail.com',     'Dương Khánh Vy',       '0911100010', 'vy.duong@gmail.com',     'TP. Hồ Chí Minh - Đà Lạt',        'active',     2, 2, 'paid'),
      ('BT2733', NULL,                     'Đỗ Minh Quân (Guest)', '0903112206', 'quan.guest@gmail.com',   'TP. Hồ Chí Minh - Đà Lạt',        'active',     2, 2, 'pending'),

      ('BT2734', 'phat.huynh@gmail.com',   'Huỳnh Tấn Phát',       '0911100011', 'phat.huynh@gmail.com',   'TP. Hồ Chí Minh - Nha Trang',     'active',     2, 3, 'paid'),
      ('BT2735', 'tram.lam@gmail.com',     'Lâm Bảo Trâm',         '0911100012', 'tram.lam@gmail.com',     'TP. Hồ Chí Minh - Nha Trang',     'active',     2, 3, 'paid'),
      ('BT2736', NULL,                     'Phan Gia Huy (Guest)', '0903112207', 'huy.guest@gmail.com',    'TP. Hồ Chí Minh - Nha Trang',     'active',     2, 2, 'paid'),
      ('BT2737', 'khoi.nguyen@gmail.com',  'Nguyễn Minh Khôi',     '0911100001', 'khoi.nguyen@gmail.com',  'TP. Hồ Chí Minh - Nha Trang',     'active',     2, 2, 'paid'),
      ('BT2738', NULL,                     'Nguyễn Bảo An (Guest)','0903112208', 'an.guest@gmail.com',     'TP. Hồ Chí Minh - Nha Trang',     'active',     2, 1, 'pending'),

      -- === F. CÁC TUYẾN MỚI TƯƠNG LAI (+1..+4 ngày) + GUEST CHECKOUT + PENDING + CANCELLED + EXPIRED ===
      ('BT2739', 'han.tran@gmail.com',     'Trần Ngọc Hân',        '0911100002', 'han.tran@gmail.com',     'TP. Hồ Chí Minh - Buôn Ma Thuột', 'active',     1, 2, 'paid'),
      ('BT2740', 'khanh.le@gmail.com',     'Lê Quốc Khánh',        '0911100003', 'khanh.le@gmail.com',     'TP. Hồ Chí Minh - Pleiku',        'active',     2, 2, 'paid'),
      ('BT2741', NULL,                     'Trịnh Thu Trang (Guest)','0903112209','trang.guest@gmail.com', 'TP. Hồ Chí Minh - Quy Nhơn',      'active',     3, 2, 'paid'),
      ('BT2742', 'thao.pham@gmail.com',    'Phạm Thanh Thảo',      '0911100004', 'thao.pham@gmail.com',    'TP. Hồ Chí Minh - Cà Mau',        'active',     1, 3, 'paid'),
      ('BT2743', 'bao.hoang@gmail.com',    'Hoàng Gia Bảo',        '0911100005', 'bao.hoang@gmail.com',    'TP. Hồ Chí Minh - Rạch Giá',      'active',     2, 2, 'paid'),
      ('BT2744', 'duyen.vo@gmail.com',     'Võ Mỹ Duyên',          '0911100006', 'duyen.vo@gmail.com',     'TP. Hồ Chí Minh - Bến Tre',       'active',     2, 2, 'paid'),
      ('BT2745', 'minh.dang@gmail.com',    'Đặng Nhật Minh',       '0911100007', 'minh.dang@gmail.com',    'Hà Nội - Đà Nẵng',                'active',     2, 3, 'paid'),
      ('BT2746', 'nhung.bui@gmail.com',    'Bùi Thị Hồng Nhung',   '0911100008', 'nhung.bui@gmail.com',    'Hà Nội - Huế',                    'active',     2, 2, 'paid'),
      ('BT2747', 'tuan.ngo@gmail.com',     'Ngô Anh Tuấn',         '0911100009', 'tuan.ngo@gmail.com',     'Đà Nẵng - Nha Trang',             'active',     2, 2, 'pending'),
      ('BT2748', NULL,                     'Hồ Quang Vinh (Guest)','0903112210', 'vinh.guest@gmail.com',   'TP. Hồ Chí Minh - Buôn Ma Thuột', 'active',     2, 2, 'cancelled'),
      ('BT2749', 'vy.duong@gmail.com',     'Dương Khánh Vy',       '0911100010', 'vy.duong@gmail.com',     'TP. Hồ Chí Minh - Cà Mau',        'active',     3, 2, 'expired'),
      ('BT2750', 'phat.huynh@gmail.com',   'Huỳnh Tấn Phát',       '0911100011', 'phat.huynh@gmail.com',   'Hà Nội - Sa Pa',                  'active',     3, 2, 'expired')
    ) AS t(code, u_email, p_name, p_phone, p_email, route_name, trip_status, day_offset, seat_cnt, b_status)
  LOOP
    -- Bỏ qua nếu mã booking đã tồn tại (idempotent)
    IF EXISTS (SELECT 1 FROM bookings WHERE booking_code = rec.code) THEN
      CONTINUE;
    END IF;

    -- Tìm chuyến phù hợp nhất với tuyến + trạng thái + khoảng ngày
    SELECT t.id, t.ticket_price, t.departure_time, sl.seat_map_json
      INTO v_trip
      FROM trips t
      JOIN routes r ON r.id = t.route_id
      JOIN buses bu ON bu.id = t.bus_id
      JOIN seat_layouts sl ON sl.id = bu.seat_layout_id
     WHERE LOWER(r.name) = LOWER(rec.route_name)
       AND t.status = rec.trip_status
     ORDER BY ABS(EXTRACT(EPOCH FROM (t.departure_time - (CURRENT_DATE + (rec.day_offset * INTERVAL '1 day') + INTERVAL '14 hours')))) ASC
     LIMIT 1;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    -- Lấy danh sách ghế HỢP LỆ và ĐANG TRỐNG trực tiếp từ seat_map_json của xe
    SELECT ARRAY(
      SELECT seat_val
      FROM (
        SELECT jsonb_array_elements_text(COALESCE(v_trip.seat_map_json->'floor1', '[]'::jsonb)) AS seat_val
        UNION ALL
        SELECT jsonb_array_elements_text(COALESCE(v_trip.seat_map_json->'floor2', '[]'::jsonb)) AS seat_val
      ) all_seats
      WHERE NOT EXISTS (
        SELECT 1 FROM tickets tk
        WHERE tk.trip_id = v_trip.id
          AND tk.seat_code = all_seats.seat_val
          AND tk.status IN ('held', 'paid', 'checked_in')
      )
      ORDER BY seat_val ASC
      LIMIT rec.seat_cnt
    ) INTO v_seats;

    IF v_seats IS NULL OR array_length(v_seats, 1) IS NULL OR array_length(v_seats, 1) < rec.seat_cnt THEN
      CONTINUE;
    END IF;

    -- Tra user_id (NULL nếu Guest Checkout)
    v_user_id := NULL;
    IF rec.u_email IS NOT NULL THEN
      SELECT id INTO v_user_id FROM users WHERE LOWER(email) = LOWER(rec.u_email) LIMIT 1;
    END IF;

    SELECT id INTO v_pickup_id FROM trip_stops WHERE trip_id = v_trip.id AND stop_type = 'pickup' ORDER BY stop_order ASC, id ASC LIMIT 1;
    SELECT id INTO v_dropoff_id FROM trip_stops WHERE trip_id = v_trip.id AND stop_type = 'dropoff' ORDER BY stop_order DESC, id ASC LIMIT 1;

    v_ticket_status := CASE rec.b_status WHEN 'pending' THEN 'held' ELSE rec.b_status END;
    v_hold_exp := CASE WHEN rec.b_status = 'pending' THEN NOW() + INTERVAL '10 minutes' ELSE NULL END;
    v_refund := CASE WHEN rec.b_status = 'cancelled' THEN v_trip.ticket_price * rec.seat_cnt ELSE 0 END;
    v_checked_at := CASE WHEN rec.b_status = 'checked_in' THEN v_trip.departure_time - INTERVAL '15 minutes' ELSE NULL END;

    INSERT INTO bookings (
      booking_code, user_id, trip_id, pickup_stop_id, dropoff_stop_id,
      passenger_name, passenger_phone, passenger_email,
      seat_count, total_amount, status, hold_expires_at, refund_amount, created_at
    ) VALUES (
      rec.code, v_user_id, v_trip.id, v_pickup_id, v_dropoff_id,
      rec.p_name, rec.p_phone, rec.p_email,
      rec.seat_cnt, v_trip.ticket_price * rec.seat_cnt, rec.b_status, v_hold_exp, v_refund,
      LEAST(NOW(), v_trip.departure_time - INTERVAL '2 days')
    )
    RETURNING id INTO v_booking_id;

    FOREACH v_seat IN ARRAY v_seats LOOP
      INSERT INTO tickets (booking_id, trip_id, seat_code, ticket_code, price, status, checked_in_at, checked_in_by)
      VALUES (
        v_booking_id,
        v_trip.id,
        v_seat,
        'TK-' || rec.code || '-' || v_seat,
        v_trip.ticket_price,
        v_ticket_status,
        v_checked_at,
        CASE WHEN rec.b_status = 'checked_in' THEN v_staff_id ELSE NULL END
      )
      ON CONFLICT (ticket_code) DO NOTHING;
    END LOOP;
  END LOOP;
END $$;

COMMIT;
