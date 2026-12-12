-- =====================================================================
-- 02_seed_data.sql
-- Dữ liệu mẫu khởi tạo sẵn cho Hệ thống Đặt vé Xe khách Liên tỉnh
-- Idempotent 100%: Chạy lại nhiều lần KHÔNG sinh trùng lặp bản ghi.
-- Mật khẩu mặc định của 4 tài khoản mẫu: 123456
-- =====================================================================

-- 1. Seed Users (Mật khẩu '123456' đã hash bằng bcrypt)
INSERT INTO users (full_name, email, phone, password_hash, role, is_verified, is_active)
VALUES
('Quản Trị Viên BusTicket', 'admin@futabus.vn', '0901000001', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'admin', TRUE, TRUE),
('Nhân Viên Soát Vé Bến Miền Đông', 'staff@futabus.vn', '0901000002', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'staff', TRUE, TRUE),
('Nguyễn Văn Khách', 'khach1@gmail.com', '0912345678', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE),
('Trần Thị Hành Khách', 'khach2@gmail.com', '0987654321', '$2a$10$WeQFWyXQBj60CvJY3RTPs.N21cZO2SZiukv6fsKo9XFnqvymTdodS', 'customer', TRUE, TRUE)
ON CONFLICT (email) DO NOTHING;

-- 2. Seed Stations (10 bến xe & điểm đón/trả lõi — chống trùng theo tên)
INSERT INTO stations (name, province, address, is_main_station, is_active)
SELECT v.name, v.province, v.address, v.is_main_station, v.is_active
FROM (VALUES
  ('Bến xe Miền Đông Mới', 'TP. Hồ Chí Minh', '501 Hoàng Hữu Nam, TP. Thủ Đức, TP.HCM', TRUE, TRUE),
  ('Bến xe Miền Tây', 'TP. Hồ Chí Minh', '395 Kinh Dương Vương, Bình Tân, TP.HCM', TRUE, TRUE),
  ('VP Hàng Xanh', 'TP. Hồ Chí Minh', '486H Điện Biên Phủ, Bình Thạnh, TP.HCM', FALSE, TRUE),
  ('Bến xe Liên tỉnh Đà Lạt', 'Lâm Đồng', '01 Tô Hiến Thành, Phường 3, TP. Đà Lạt', TRUE, TRUE),
  ('VP Bảo Lộc', 'Lâm Đồng', '280 Trần Phú, TP. Bảo Lộc, Lâm Đồng', FALSE, TRUE),
  ('Bến xe Phía Nam Nha Trang', 'Khánh Hòa', 'Km6 Đường 23/10, Vĩnh Trung, Nha Trang', TRUE, TRUE),
  ('Bến xe Trung tâm Đà Nẵng', 'Đà Nẵng', 'Tôn Đức Thắng, Hòa Minh, Liên Chiểu, Đà Nẵng', TRUE, TRUE),
  ('Bến xe Trung tâm Cần Thơ', 'Cần Thơ', 'QL1A, Hưng Thạnh, Cái Răng, Cần Thơ', TRUE, TRUE),
  ('Bến xe Vũng Tàu', 'Bà Rịa - Vũng Tàu', '192 Nam Kỳ Khởi Nghĩa, Phường 3, TP. Vũng Tàu', TRUE, TRUE),
  ('Bến xe Phan Thiết', 'Bình Thuận', '01 Từ Văn Tư, Phú Thủy, TP. Phan Thiết', TRUE, TRUE)
) AS v(name, province, address, is_main_station, is_active)
WHERE NOT EXISTS (SELECT 1 FROM stations s WHERE LOWER(s.name) = LOWER(v.name));

-- 3. Seed Routes (5 tuyến xe chính — chống trùng theo tên)
INSERT INTO routes (name, origin_province, destination_province, distance_km, duration_hours, base_price, description, is_active)
SELECT v.name, v.origin_province, v.destination_province, v.distance_km, v.duration_hours, v.base_price, v.description, v.is_active
FROM (VALUES
  ('TP. Hồ Chí Minh - Đà Lạt', 'TP. Hồ Chí Minh', 'Lâm Đồng', 305, 6.5, 320000, 'Tuyến cao tốc Dầu Giây - Bảo Lộc - Đà Lạt, xe giường nằm Limousine cao cấp.', TRUE),
  ('TP. Hồ Chí Minh - Nha Trang', 'TP. Hồ Chí Minh', 'Khánh Hòa', 430, 8.0, 380000, 'Chạy cao tốc Phan Thiết - Vĩnh Hảo - Cam Lâm rút ngắn thời gian di chuyển.', TRUE),
  ('TP. Hồ Chí Minh - Cần Thơ', 'TP. Hồ Chí Minh', 'Cần Thơ', 170, 3.5, 180000, 'Tuyến cao tốc Trung Lương - Mỹ Thuận - Cần Thơ khởi hành mỗi 30 phút.', TRUE),
  ('TP. Hồ Chí Minh - Vũng Tàu', 'TP. Hồ Chí Minh', 'Bà Rịa - Vũng Tàu', 115, 2.5, 160000, 'Tuyến cao tốc Long Thành - Quốc lộ 51 đi trung tâm TP. Vũng Tàu.', TRUE),
  ('TP. Hồ Chí Minh - Phan Thiết', 'TP. Hồ Chí Minh', 'Bình Thuận', 195, 3.0, 210000, 'Tuyến cao tốc Dầu Giây - Phan Thiết chỉ 3 tiếng di chuyển.', TRUE)
) AS v(name, origin_province, destination_province, distance_km, duration_hours, base_price, description, is_active)
WHERE NOT EXISTS (SELECT 1 FROM routes r WHERE LOWER(r.name) = LOWER(v.name));

-- 4. Seed Seat Layouts (2 sơ đồ ghế mẫu 2 tầng — chống trùng theo tên)
INSERT INTO seat_layouts (name, total_seats, total_floors, rows_per_floor, cols_per_floor, seat_map_json)
SELECT v.name, v.total_seats, v.total_floors, v.rows_per_floor, v.cols_per_floor, v.seat_map_json::jsonb
FROM (VALUES
  ('Limousine 22 Phòng Đôi VIP', 22, 2, 6, 2, '{"floor1":["A01","A02","A03","A04","A05","A06","A07","A08","A09","A10","A11"],"floor2":["B01","B02","B03","B04","B05","B06","B07","B08","B09","B10","B11"]}'),
  ('Giường Nằm Tiêu Chuẩn 34 Chỗ', 34, 2, 6, 3, '{"floor1":["A01","A02","A03","A04","A05","A06","A07","A08","A09","A10","A11","A12","A13","A14","A15","A16","A17"],"floor2":["B01","B02","B03","B04","B05","B06","B07","B08","B09","B10","B11","B12","B13","B14","B15","B16","B17"]}')
) AS v(name, total_seats, total_floors, rows_per_floor, cols_per_floor, seat_map_json)
WHERE NOT EXISTS (SELECT 1 FROM seat_layouts sl WHERE LOWER(sl.name) = LOWER(v.name));

-- 5. Seed Buses (6 xe khách lõi)
INSERT INTO buses (license_plate, seat_layout_id, bus_type, amenities, status)
SELECT v.license_plate,
       (SELECT id FROM seat_layouts WHERE LOWER(name) = LOWER(v.layout_name) ORDER BY id ASC LIMIT 1),
       v.bus_type, v.amenities, v.status
FROM (VALUES
  ('51B-289.01', 'Limousine 22 Phòng Đôi VIP', 'Limousine 22 Phòng', 'Wifi 5G, Màn hình TV riêng, Cổng sạc USB, Chăn gối, Nước suối', 'active'),
  ('51B-289.02', 'Limousine 22 Phòng Đôi VIP', 'Limousine 22 Phòng', 'Wifi 5G, Ghế Massage, Cổng sạc Type-C, Khăn lạnh, Nước suối', 'active'),
  ('51B-340.11', 'Giường Nằm Tiêu Chuẩn 34 Chỗ', 'Giường Nằm 34 Chỗ', 'Wifi, Điều hòa, Cổng sạc USB, Nước suối', 'active'),
  ('51B-340.12', 'Giường Nằm Tiêu Chuẩn 34 Chỗ', 'Giường Nằm 34 Chỗ', 'Wifi, Điều hòa, Cổng sạc USB, Nước suối', 'active'),
  ('51B-340.15', 'Limousine 22 Phòng Đôi VIP', 'Limousine 22 Phòng', 'Wifi 5G, Màn hình giải trí, Cổng sạc USB', 'active'),
  ('51B-999.88', 'Giường Nằm Tiêu Chuẩn 34 Chỗ', 'Giường Nằm 34 Chỗ', 'Wifi, Điều hòa', 'maintenance')
) AS v(license_plate, layout_name, bus_type, amenities, status)
ON CONFLICT (license_plate) DO NOTHING;

-- 6. Seed Articles (Tin tức, Chính sách, FAQ)
INSERT INTO articles (title, slug, category, summary, content, is_published)
VALUES
('Khuyến mãi mở tuyến Cao tốc TP.HCM - Phan Thiết - Nha Trang', 'khuyen-mai-cao-toc-nha-trang', 'promotion', 'Giảm ngay 15% giá vé cho hành khách đặt vé trực tuyến sớm trước 3 ngày.', 'Nội dung chi tiết chương trình ưu đãi đặt vé trực tuyến trên hệ thống BusTicket...', TRUE),
('Chính sách hoàn vé và hủy vé trực tuyến', 'chinh-sach-hoan-huy-ve', 'policy', 'Quy định hủy vé trước 24 giờ khởi hành và hoàn tiền 100% khi nhà xe hủy chuyến.', 'Khách hàng được phép hủy vé trực tuyến trước giờ khởi hành tối thiểu 24 giờ và nhận hoàn tiền 100%...', TRUE),
('Hướng dẫn giữ ghế 10 phút và nhận vé điện tử QR qua Email', 'huong-dan-giu-ghe-va-nhan-ve-qr', 'faq', 'Giải đáp thắc mắc về cơ chế khóa ghế tạm thời 10 phút khi thanh toán.', 'Khi quý khách chọn ghế và bấm Tiếp tục, hệ thống sẽ khóa ghế trong vòng 10 phút để hoàn tất thanh toán...', TRUE)
ON CONFLICT (slug) DO NOTHING;

-- 7. Seed Trips (12 chuyến xe mẫu cơ bản — chống trùng theo tuyến + xe + giờ khởi hành)
INSERT INTO trips (route_id, bus_id, departure_time, arrival_time, ticket_price, status)
SELECT r.id, b.id, v.dep_time, v.arr_time, v.price, 'active'
FROM (VALUES
  ('TP. Hồ Chí Minh - Đà Lạt', '51B-289.01', CURRENT_DATE + INTERVAL '1 day 07 hours', CURRENT_DATE + INTERVAL '1 day 13 hours 30 minutes', 350000),
  ('TP. Hồ Chí Minh - Đà Lạt', '51B-340.11', CURRENT_DATE + INTERVAL '1 day 22 hours', CURRENT_DATE + INTERVAL '2 days 04 hours 30 minutes', 320000),
  ('TP. Hồ Chí Minh - Đà Lạt', '51B-289.02', CURRENT_DATE + INTERVAL '2 days 08 hours', CURRENT_DATE + INTERVAL '2 days 14 hours 30 minutes', 350000),
  ('TP. Hồ Chí Minh - Nha Trang', '51B-340.15', CURRENT_DATE + INTERVAL '1 day 20 hours', CURRENT_DATE + INTERVAL '2 days 04 hours', 420000),
  ('TP. Hồ Chí Minh - Nha Trang', '51B-340.12', CURRENT_DATE + INTERVAL '1 day 21 hours 30 minutes', CURRENT_DATE + INTERVAL '2 days 05 hours 30 minutes', 380000),
  ('TP. Hồ Chí Minh - Nha Trang', '51B-289.01', CURRENT_DATE + INTERVAL '2 days 20 hours', CURRENT_DATE + INTERVAL '3 days 04 hours', 420000),
  ('TP. Hồ Chí Minh - Cần Thơ', '51B-340.11', CURRENT_DATE + INTERVAL '1 day 06 hours', CURRENT_DATE + INTERVAL '1 day 09 hours 30 minutes', 180000),
  ('TP. Hồ Chí Minh - Cần Thơ', '51B-340.12', CURRENT_DATE + INTERVAL '1 day 14 hours', CURRENT_DATE + INTERVAL '1 day 17 hours 30 minutes', 180000),
  ('TP. Hồ Chí Minh - Vũng Tàu', '51B-289.02', CURRENT_DATE + INTERVAL '1 day 07 hours 30 minutes', CURRENT_DATE + INTERVAL '1 day 10 hours', 160000),
  ('TP. Hồ Chí Minh - Vũng Tàu', '51B-340.15', CURRENT_DATE + INTERVAL '1 day 15 hours', CURRENT_DATE + INTERVAL '1 day 17 hours 30 minutes', 160000),
  ('TP. Hồ Chí Minh - Phan Thiết', '51B-340.11', CURRENT_DATE + INTERVAL '1 day 08 hours', CURRENT_DATE + INTERVAL '1 day 11 hours', 210000),
  ('TP. Hồ Chí Minh - Phan Thiết', '51B-340.12', CURRENT_DATE + INTERVAL '1 day 16 hours', CURRENT_DATE + INTERVAL '1 day 19 hours', 210000)
) AS v(route_name, license_plate, dep_time, arr_time, price)
JOIN routes r ON LOWER(r.name) = LOWER(v.route_name)
JOIN buses b ON b.license_plate = v.license_plate
WHERE NOT EXISTS (
  SELECT 1 FROM trips t
  WHERE t.route_id = r.id AND t.bus_id = b.id AND t.departure_time = v.dep_time
);

-- 8. Seed Trip Stops (Điểm đón & Điểm trả cho toàn bộ 12 chuyến cơ bản — chống trùng)
INSERT INTO trip_stops (trip_id, station_id, stop_type, stop_time, stop_order)
SELECT t.id, st.id, m.stop_type, t.departure_time + m.offset_iv, m.stop_order
FROM trips t
JOIN routes r ON r.id = t.route_id
JOIN (VALUES
  ('TP. Hồ Chí Minh - Đà Lạt', 'VP Hàng Xanh', 'pickup', INTERVAL '-30 minutes', 1),
  ('TP. Hồ Chí Minh - Đà Lạt', 'Bến xe Miền Đông Mới', 'pickup', INTERVAL '0 minutes', 2),
  ('TP. Hồ Chí Minh - Đà Lạt', 'VP Bảo Lộc', 'dropoff', INTERVAL '4 hours', 1),
  ('TP. Hồ Chí Minh - Đà Lạt', 'Bến xe Liên tỉnh Đà Lạt', 'dropoff', INTERVAL '6 hours 30 minutes', 2),
  ('TP. Hồ Chí Minh - Nha Trang', 'Bến xe Miền Đông Mới', 'pickup', INTERVAL '0 minutes', 1),
  ('TP. Hồ Chí Minh - Nha Trang', 'Bến xe Phía Nam Nha Trang', 'dropoff', INTERVAL '8 hours', 1),
  ('TP. Hồ Chí Minh - Cần Thơ', 'Bến xe Miền Tây', 'pickup', INTERVAL '0 minutes', 1),
  ('TP. Hồ Chí Minh - Cần Thơ', 'Bến xe Trung tâm Cần Thơ', 'dropoff', INTERVAL '3 hours 30 minutes', 1),
  ('TP. Hồ Chí Minh - Vũng Tàu', 'Bến xe Miền Đông Mới', 'pickup', INTERVAL '0 minutes', 1),
  ('TP. Hồ Chí Minh - Vũng Tàu', 'Bến xe Vũng Tàu', 'dropoff', INTERVAL '2 hours 30 minutes', 1),
  ('TP. Hồ Chí Minh - Phan Thiết', 'Bến xe Miền Đông Mới', 'pickup', INTERVAL '0 minutes', 1),
  ('TP. Hồ Chí Minh - Phan Thiết', 'Bến xe Phan Thiết', 'dropoff', INTERVAL '3 hours', 1)
) AS m(route_name, station_name, stop_type, offset_iv, stop_order)
  ON LOWER(r.name) = LOWER(m.route_name)
JOIN stations st ON LOWER(st.name) = LOWER(m.station_name)
WHERE NOT EXISTS (
  SELECT 1 FROM trip_stops ts
  WHERE ts.trip_id = t.id AND ts.station_id = st.id AND ts.stop_type = m.stop_type
);
