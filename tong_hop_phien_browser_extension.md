# Tổng hợp phiên làm Browser Extension ABSA

**Ngày:** 28/11/2026  
**Dự án:** `phobert-absa-local`

## Mục tiêu

Xây dựng extension Chrome Manifest V3 bằng Vite, React và TypeScript để thu thập review trên trang bán điện thoại, gửi bình luận đến FastAPI PhoBERT ABSA, rồi hiển thị phân tích cảm xúc và thống kê spam.

## Những phần đã hoàn thành

### Bước 1 — Khởi tạo extension và mở CORS

- Cập nhật `phobert-absa-local/backend/app.py`: cho phép origin Vite localhost và origin extension `chrome-extension://` / `moz-extension://`; bật credentials và mở các method/header.
- Tạo khung `phobert-absa-local/extension/` với Manifest V3, Vite, TypeScript, React, popup HTML, service worker, content script và kiểu dữ liệu dùng chung.
- Cài dependencies npm và tạo `package-lock.json`.
- Build extension thành công; output nằm trong `extension/dist/` (được ignore bởi Git).
- Người dùng đã nạp extension và xác nhận service worker in `VN Smartphone ABSA Extension initialized.` mà không có lỗi manifest.

### Bước 2 — Scraper review

- Tạo `extension/src/content/scraper.ts` với selector nhiều tầng cho Thế Giới Di Động và CellphoneS, fallback selector chung, ưu tiên nội dung đang bôi đen, loại trùng và giới hạn 200 bình luận.
- Giới hạn thao tác mở rộng review tối đa 3 lần; lọc một số metadata giao diện và phản hồi QTV/shop.
- Nối listener `SCRAPE_REVIEWS` trong `extension/src/content/index.ts`.
- Thêm FPT Shop, Shopee và Tiki vào phạm vi content script trong `extension/public/manifest.json` để hỗ trợ trường hợp người dùng bôi đen văn bản.
- Người dùng xác nhận `content.js` đã được tiêm vào trang Thế Giới Di Động.

### Bước 3 — Background worker và popup

- `extension/src/background/service-worker.ts` xử lý message `ANALYZE_BATCH`, gọi `POST /api/analyze/batch`, đọc URL backend từ `chrome.storage.local` và trả lỗi kết nối rõ ràng.
- Tạo popup với nút quét/phân tích, cấu hình API URL, trạng thái tải, thông báo lỗi, cache kết quả theo tab, thống kê tổng review/sạch/spam, biểu đồ cảm xúc cho 10 khía cạnh và danh sách review/spam có thể lọc.
- Thêm `AspectBars.tsx` và `ReviewList.tsx`.
- Kiểu phản hồi trong `src/shared/types.ts` được khớp theo backend đang có: `total_comments`, `results` và `spam_comments` dạng object (thay vì tên trường trong schema mẫu cũ).

### Bước 4 — Widget Shadow DOM trên trang sản phẩm

- Tạo `extension/src/content/injector.ts`: tự nhận diện trang chi tiết TGDĐ/CellphoneS, gắn widget dưới tiêu đề sản phẩm trong Shadow DOM và đợi DOM nếu phần tiêu đề được render trễ.
- Trì hoãn lần chèn đầu 800 ms để tránh can thiệp sớm vào quá trình hydrate; giữ `MutationObserver` hoạt động và gắn lại sau 400 ms nếu React của trang xóa widget khi render lại.
- Đã tái cấu trúc widget thành Floating Edge Dock + Shadow DOM Drawer: host gắn trực tiếp vào `document.documentElement`, theo dõi URL SPA bằng `popstate` và interval, không còn phụ thuộc vị trí `<h1>` hoặc `MutationObserver` DOM.
- Scraper đã được thay bằng pipeline site-agnostic gồm selection override, JSON-LD, heuristic vùng review/card lặp và fetch nền trang review khi dữ liệu tại chỗ ít hơn năm review.
- Thêm dò bottom-up toàn trang để tìm card review từ tín hiệu như “đã mua”, “hữu ích”, thời gian và cụm sao; việc thiếu tiêu đề vùng review không còn làm tầng heuristic dừng sớm.
- Kết hợp kết quả JSON-LD, bottom-up và heuristic cho cả trang hiện tại lẫn HTML tải nền; giữ ưu tiên văn bản bôi đen, lọc metadata/phản hồi, loại trùng và giới hạn 200 bình luận.
- Thêm log `console.debug("[ABSA Scraper]", ...)` ghi số lượng review theo selection, JSON-LD, bottom-up, heuristic và tổng cuối.
- Nút “Phân tích nhanh” gọi scraper, gửi batch đến background worker, rồi hiển thị tổng số review, số sạch/spam, tỷ lệ spam cùng Top điểm khen/chê.
- Render dữ liệu backend bằng `textContent`/DOM nodes để tránh đưa nội dung lỗi hoặc dữ liệu vào `innerHTML`.
- Gọi `mountInPageWidget()` trong content script, đồng thời giữ listener `SCRAPE_REVIEWS` cho Popup.
- Đảm bảo bundle `content.js` không còn import chunk module; Chrome content script trong manifest dùng file classic script.
- Chặn thao tác mở rộng review click vào anchor điều hướng; thêm `collectFromRoot()` để quét từ `document` hoặc HTML parse bằng DOMParser; scraper TGDĐ tải thêm trang `/danh-gia` bằng fetch nền, không điều hướng tab.

## Kiểm tra đã thực hiện

- `npm run build` — thành công sau khi hoàn tất Bước 3.
- `npx tsc --noEmit` — thành công.
- Người dùng đã cài các gói Python trong `.venv` và Uvicorn báo `Application startup complete.`
- Sau khi checkpoint được chép đủ, `GET /api/health?preload=true` trả `status: ok`, `checkpoint_exists: true`, `model_loaded: true`, `model_ready: true`.
- Gửi thử `POST /api/analyze/batch` thành công (HTTP 200), trả về 10 kết quả khía cạnh cho một bình luận và `spam_count: 0`.
- Sau Bước 4, `npx tsc --noEmit` và `npm run build` đều thành công; xác nhận `dist/content.js` không có module import ở đầu file.
- Sau bổ sung bottom-up scraper, `npx tsc --noEmit` và `npm run build` tiếp tục thành công; `dist/content.js` vẫn classic script không có import ở đầu file.

## Tình trạng hiện tại và việc còn lại

Checkpoint PhoBERT đã được chép đủ vào `phobert-absa-local/model/`, và API đã được kiểm tra preload cùng một lần suy luận batch thành công trên CPU. Để kiểm tra thay đổi scraper mới, tải lại extension tại `chrome://extensions/`, refresh trang sản phẩm và xem log `[ABSA Scraper]` trong DevTools.

Người dùng cập nhật môi trường `.venv` lên scikit-learn 1.9.1; `backend/requirements.txt` đã được cập nhật để ghim cùng phiên bản. `spam_filter.joblib` được tạo bằng scikit-learn 1.6.1 nên có thể còn phát cảnh báo tương thích khi nạp artifact.

Môi trường có Transformers 4.57.6, trong khi `config.json` ghi `transformers_version: 5.22.1`; tuy vậy, health preload đã xác nhận checkpoint load thành công. API đang phản hồi trên `127.0.0.1:8000`.

## Lệnh chạy backend

Từ thư mục `phobert-absa-local`:

```powershell
.\.venv\Scripts\Activate.ps1
python -m uvicorn backend.app:app --reload --port 8000
```

Backend health: `http://127.0.0.1:8000/api/health`  
Swagger: `http://127.0.0.1:8000/docs`
