# Kế hoạch Triển khai Browser Extension — Hệ thống Phân tích Cảm xúc theo Khía cạnh (ABSA)

**Dự án:** Hệ thống phân tích cảm xúc theo khía cạnh (ABSA) đối với đánh giá smartphone tiếng Việt sử dụng PhoBERT  
**Thành phần:** Chrome / Edge Browser Extension (Manifest V3)  
**Tích hợp Backend:** FastAPI (`POST /api/analyze/batch` kèm bộ lọc Spam/Fake Review)  

---

## 1. Mục tiêu & Phạm vi Chức năng

### 1.1. Mục tiêu sản phẩm
Xây dựng tiện ích mở rộng trình duyệt giúp người tiêu dùng và nhà phân tích đánh giá nhanh chất lượng một mẫu smartphone ngay khi đang xem trang sản phẩm, không cần đọc thủ công hàng trăm bình luận. Extension tự động thu thập đánh giá trên trang, lọc bỏ bình luận spam/ảo qua Backend và trực quan hóa mức độ hài lòng theo **10 khía cạnh tiêu chuẩn** (`SCREEN`, `CAMERA`, `BATTERY`, `PERFORMANCE`, `STORAGE`, `DESIGN`, `PRICE`, `FEATURES`, `GENERAL`, `SER&ACC`).

### 1.2. Phạm vi trang web hỗ trợ
1. **Thế Giới Di Động** (`https://www.thegioididong.com/*`) — hỗ trợ đầy đủ auto-scrape vùng bình luận đánh giá sản phẩm và nhúng thẻ tóm tắt trực tiếp trên trang.
2. **CellphoneS** (`https://cellphones.com.vn/*`) — hỗ trợ đầy đủ auto-scrape vùng bình luận đánh giá sản phẩm và nhúng thẻ tóm tắt trực tiếp trên trang.
3. **Chế độ dự phòng (Universal Fallback):** Hoạt động trên mọi trang web khác bằng cách lấy đoạn văn bản người dùng bôi đen (`window.getSelection()`) hoặc cho phép dán trực tiếp danh sách bình luận vào Popup.

---

## 2. Kiến trúc Hệ thống & Luồng Dữ liệu

```text
[ Trang Sản Phẩm (TGDĐ / CellphoneS) ]
       │
       ├──► (1) Content Script (scraper.ts) thu thập tối đa 200 reviews (loại trùng, làm sạch khoảng trắng)
       │
       ▼
[ Background Service Worker (service-worker.ts) ] ──► Kiểm tra Cache (chrome.storage.session theo URL)
       │
       ├──► (2) Gửi HTTP POST tới http://localhost:8000/api/analyze/batch (tránh lỗi Mixed Content / CORS)
       │
       ▼
[ FastAPI Backend ]
       ├──► Bước 1: Hybrid Spam Filter (Rule-based Regex + TF-IDF Classifier) loại bỏ spam/seeding
       └──► Bước 2: PhoBERT ABSA Model phân tích cảm xúc trên các bình luận sạch
       │
       ▼
[ Trả về JSON Kết quả ]
       ├──► (3a) Extension Popup: Biểu đồ 10 khía cạnh, thống kê tỷ lệ spam, bộ lọc bình luận chi tiết
       └──► (3b) In-page Widget (Shadow DOM): Thẻ tóm tắt Top điểm khen / điểm chê ngay dưới tên máy
```

### Các quyết định kỹ thuật đã chốt
* **Chuẩn Manifest V3:** Đảm bảo tương thích hoàn toàn với Google Chrome và Microsoft Edge hiện hành.
* **Tech Stack:** Vite + React + TypeScript + TailwindCSS (đồng bộ với `phobert-absa-local/frontend`).
* **Gọi API qua Service Worker:** Trình duyệt chặn trang `https://` gọi trực tiếp tới `http://localhost:8000` (Mixed Content). Đẩy toàn bộ lệnh `fetch()` vào `service-worker.ts` xử lý dứt điểm vấn đề này.
* **Cô lập giao diện nhúng bằng Shadow DOM:** Thẻ tóm tắt nhúng trực tiếp lên trang bán lẻ được bọc trong `attachShadow({ mode: 'open' })` để CSS của TGDĐ/CellphoneS không làm vỡ giao diện Extension.
* **Cơ chế Cache theo URL:** Lưu tạm kết quả phân tích vào `chrome.storage.session` trong phiên làm việc hiện tại để mở lại Popup tức thì mà không phải gọi lại PhoBERT.

---

## 3. Cấu trúc Thư mục Dự án

Thư mục `extension/` được đặt ngang hàng với `backend/` và `frontend/` trong `phobert-absa-local/`:

```text
phobert-absa-local/
├── backend/
├── frontend/
├── model/
└── extension/
    ├── public/
    │   ├── manifest.json              # Khai báo Manifest V3, permissions, host_permissions
    │   └── icons/                     # Bộ icon 16x16, 48x48, 128x128
    ├── src/
    │   ├── background/
    │   │   └── service-worker.ts      # Nhận message từ UI/Content Script, gọi API & quản lý cache
    │   ├── content/
    │   │   ├── scraper.ts             # Bộ đọc DOM cho TGDĐ, CellphoneS và fallback selection
    │   │   ├── injector.ts            # Nhúng thẻ tóm tắt nhanh vào trang sản phẩm qua Shadow DOM
    │   │   └── widget.css             # CSS nội bộ cho Shadow DOM
    │   ├── popup/
    │   │   ├── main.tsx               # Entry point của Popup
    │   │   ├── Popup.tsx              # Màn hình chính, điều phối trạng thái & cài đặt URL server
    │   │   ├── AspectChart.tsx        # Thanh tỷ lệ Positive / Neutral / Negative theo 10 khía cạnh
    │   │   └── ReviewExplorer.tsx     # Lọc bình luận sạch theo khía cạnh & tab xem các câu spam bị chặn
    │   └── shared/
    │       ├── constants.ts           # Danh sách 10 khía cạnh chuẩn & bảng nhãn tiếng Việt tương ứng
    │       ├── types.ts               # Interface TypeScript khớp schema /api/analyze/batch
    │       └── api.ts                 # Hàm giao tiếp FastAPI & xử lý timeout / lỗi kết nối
    ├── index.html                     # HTML gốc cho Popup
    ├── package.json
    ├── tsconfig.json
    └── vite.config.ts                 # Cấu hình build đa entry-point (popup, content, background)
```

---

## 4. Đặc tả Giao tiếp API (Contract với Backend)

### 4.1. Cấu hình CORS tại `backend/app.py`
Bổ sung `CORSMiddleware` cho phép origin từ Extension và localhost:
* `allow_origins=["*"]` (hoặc regex `^chrome-extension://.*$`)
* `allow_methods=["GET", "POST", "OPTIONS"]`
* `allow_headers=["*"]`

### 4.2. Endpoint sử dụng: `POST /api/analyze/batch`
* **Request Payload:**
  ```json
  {
    "comments": [
      "Màn hình đẹp sắc nét, pin trâu dùng cả ngày",
      "Hình ảnh chỉ mang tính chất nhận xu thôi nhé"
    ],
    "aspects": [
      "SCREEN", "CAMERA", "BATTERY", "PERFORMANCE", "STORAGE",
      "DESIGN", "PRICE", "FEATURES", "GENERAL", "SER&ACC"
    ]
  }
  ```
* **Dữ liệu hiển thị trên Extension từ Response:**
  * `total_comments`: Tổng số bình luận gửi lên (`<= 200`).
  * `clean_count` & `spam_count` (kèm `spam_rate`): Hiển thị huy hiệu độ tin cậy đánh giá.
  * `results`: Danh sách kết quả cảm xúc theo từng khía cạnh cho các bình luận sạch để tổng hợp biểu đồ và bộ lọc.
  * `spam_comments`: Danh sách các câu bị loại kèm lý do (hiển thị ở tab phụ để minh chứng khả năng lọc ảo khi demo).

---

## 5. Thiết kế Giao diện Người dùng (UI/UX Specification)

### 5.1. Extension Popup (Kích thước `420px x 580px`)
1. **Header:** Tên tiện ích, trạng thái kết nối Backend (chấm xanh `Connected` / đỏ `Offline`), nút bánh răng đổi URL API (mặc định `http://localhost:8000`).
2. **Thanh hành động & Thống kê tổng quan:**
   * Nút chính: **"Quét & Phân tích trang này"** (và nút **"Làm mới"** để bỏ qua cache).
   * Thẻ chỉ số nhanh: `Tổng quét: 120` | `Hợp lệ: 104` | `Đã lọc Spam/Ảo: 16 (13.3%)`.
3. **Biểu đồ Tổng hợp 10 Khía cạnh (`AspectChart`):**
   * Hiển thị danh sách các khía cạnh có lượt đề cập (`> 0`), sắp xếp giảm dần theo tổng số lượt nhắc tới.
   * Mỗi hàng gồm tên tiếng Việt (VD: *Pin & Sạc*, *Camera*, *Màn hình*), thanh ngang phân chia 3 màu: Xanh lá (`Positive`), Xám (`Neutral`), Đỏ (`Negative`) kèm con số cụ thể.
4. **Khu vực Lọc Bình luận (`ReviewExplorer`):**
   * Bấm vào một khía cạnh bất kỳ trên biểu đồ để lọc danh sách các bình luận đề cập đến khía cạnh đó (có gắn tag màu cảm xúc).
   * Chuyển sang tab **"Bình luận Spam đã lọc"** để kiểm tra các đánh giá ảo bị chặn.

### 5.2. Widget Nhúng Trực Tiếp (In-page Summary Card)
* Chèn tự động ngay bên dưới khối giá bán trên trang chi tiết sản phẩm của TGDĐ / CellphoneS.
* Gồm 1 nút **"Phân tích nhanh ABSA"**; sau khi có kết quả sẽ mở rộng thành thẻ tóm tắt gọn:
  * **Điểm mạnh nổi bật:** Top 3 khía cạnh có tỷ lệ Positive cao nhất.
  * **Điểm cần lưu ý:** Top 3 khía cạnh có tỷ lệ Negative cao nhất.
  * Nút **"Xem chi tiết 10 khía cạnh"** để mở đầy đủ danh sách ngay tại chỗ.

---

## 6. Lộ trình Thực hiện Chi tiết (4 Bước)

| Bước | Hạng mục công việc | Tiêu chí hoàn thành (Definition of Done) |
| :--- | :--- | :--- |
| **Bước 1** | **Cập nhật CORS Backend & Dựng khung Extension** | • Cập nhật `CORSMiddleware` trong `backend/app.py`.<br>• Tạo thư mục `extension/` với `manifest.json` (MV3), `vite.config.ts`, `tsconfig.json`.<br>• Build thành công ra `extension/dist` và nạp thử vào `chrome://extensions` không có cảnh báo lỗi. |
| **Bước 2** | **Xây dựng DOM Scraper & Service Worker** | • Hoàn thiện `scraper.ts` trích xuất bình luận trên TGDĐ, CellphoneS (tự động loại trùng và giới hạn 200 câu) + hỗ trợ bôi đen text trên trang bất kỳ.<br>• Hoàn thiện `service-worker.ts` gọi `POST /api/analyze/batch` và lưu cache `chrome.storage.session`. |
| **Bước 3** | **Phát triển Giao diện Popup & Biểu đồ** | • Hoàn thiện `Popup.tsx`, `AspectChart.tsx`, `ReviewExplorer.tsx`.<br>• Hiển thị đầy đủ tỷ lệ spam đã lọc, thanh cảm xúc 10 khía cạnh, bộ lọc review theo khía cạnh và cấu hình URL server. |
| **Bước 4** | **Nhúng In-page Widget & Kiểm thử Thực tế** | • Hoàn thiện `injector.ts` dùng Shadow DOM nhúng thẻ tóm tắt lên trang sản phẩm.<br>• Kiểm thử thực tế trên 3–5 mẫu điện thoại tại TGDĐ và CellphoneS, kiểm tra các tình huống lỗi (tắt server, trang không có review, nhiều emoji/spam). |

---

## 7. Kế hoạch Kiểm thử (Test Cases)

1. **TC01 – Cào dữ liệu trang TGDĐ & CellphoneS:** Mở trang chi tiết iPhone/Samsung có nhiều đánh giá, bấm quét $\rightarrow$ thu thập đúng nội dung bình luận, không dính tên người dùng hay ngày tháng thừa, số lượng không vượt quá 200.
2. **TC02 – Lọc Spam & Bảo toàn Emoji:** Trang có xen kẽ bình luận nhận xu/quảng cáo và bình luận chứa emoji (`😍`, `🔋`, `😡`) $\rightarrow$ câu spam bị tách vào mục *Đã lọc Spam*, câu chứa emoji được giữ lại và phân tích đúng khía cạnh.
3. **TC03 – Lọc bình luận theo khía cạnh:** Bấm vào khía cạnh `BATTERY` (Pin) $\rightarrow$ chỉ hiển thị các bình luận có nhắc tới pin kèm đúng nhãn tích cực/tiêu cực.
4. **TC04 – Xử lý sự cố mất kết nối Backend:** Tắt server FastAPI và bấm phân tích $\rightarrow$ hiển thị thông báo hướng dẫn kiểm tra server rõ ràng, không treo giao diện.
5. **TC05 – Chế độ Fallback bôi đen văn bản:** Mở một bài viết/diễn đàn công nghệ bất kỳ, bôi đen 3–4 nhận xét về điện thoại và mở Extension $\rightarrow$ phân tích thành công đoạn văn bản đã chọn.