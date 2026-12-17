# Product Requirements Document (PRD)

## Tên dự án: Hệ thống phân tích cảm xúc theo khía cạnh (ABSA) đối với đánh giá smartphone tiếng Việt sử dụng PhoBERT
**Mã dự án:** ABSA-PHONE-VN  
**Loại tài liệu:** Product Requirements Document (PRD)  
**Phiên bản:** 1.0  
**Đối tượng:** Đồ án tốt nghiệp / Dự án kỹ thuật phần mềm & AI  

---

## 1. Giới thiệu & Bối cảnh (Overview & Context)

### 1.1. Bối cảnh thị trường
Thị trường smartphone và thương mại điện tử tại Việt Nam phát triển nhanh chóng với hàng trăm ngàn lượt đánh giá mỗi tháng trên các nền tảng bán lẻ (CellphoneS, Thế Giới Di Động, FPT Shop, Shopee, Tiki). Tuy nhiên:
- Khách hàng không có thời gian đọc hàng trăm bình luận để cân nhắc ưu/nhược điểm từng linh kiện/tính năng (màn hình, thời lượng pin, độ nét camera, giá bán).
- Doanh nghiệp bán lẻ hoặc hãng sản xuất khó tổng hợp insight chi tiết theo từng thuộc tính sản phẩm nếu chỉ dựa vào số sao đánh giá hoặc phân tích cảm xúc mức độ cả câu (Sentence-level Sentiment Analysis).

### 1.2. Mục tiêu sản phẩm
Xây dựng một hệ thống hoàn chỉnh:
1. **Model NLP**: Áp dụng mô hình ngôn ngữ tiếng Việt tiền huấn luyện (`PhoBERT`) để giải quyết bài toán Phân tích cảm xúc theo khía cạnh (Aspect Category Sentiment Analysis - ACSA) trên tập dữ liệu đánh giá smartphone.
2. **Data Pipeline**: Thu thập, làm sạch và chuẩn hóa văn bản review tiếng Việt đặc thù (chứa teencode, từ lóng công nghệ).
3. **Application & Dashboard**: Cung cấp giao diện trực quan cho người tiêu dùng và doanh nghiệp để xem báo cáo phân tích theo từng khía cạnh của từng dòng máy.

---

## 2. Mục tiêu & Chỉ số đo lường (Goals & Metrics)

### 2.1. Mục tiêu kinh doanh / học thuật
- Đạt điểm phản biện và bảo vệ xuất sắc trong hội đồng khoa học.
- Đưa ra giải pháp kỹ thuật có tính ứng dụng thực tế cao, khả năng triển khai với chi phí hạ tầng thấp.

### 2.2. Chỉ số thành công (Success Metrics)
| Tiêu chí | Metric | Mục tiêu (Target) |
| :--- | :--- | :--- |
| **Độ chính xác NLP** | Macro F1-Score (loại trừ nhãn None) | $\ge 0.78$ trên tập kiểm thử (Test Set) |
| **Độ chính xác tổng quan** | Micro F1-Score | $\ge 0.85$ |
| **Độ trễ API** | Latency (Inference time trên CPU) | $< 250\text{ ms}$ / bình luận (ONNX Runtime) |
| **Hiệu năng hệ thống** | Throughput | Xử lý $\ge 50$ reviews/giây ở chế độ batch |
| **Chất lượng dữ liệu** | Coverage khía cạnh | Phủ đủ 10 khía cạnh tiêu chuẩn của smartphone |

---

## 3. Chân dung người dùng (User Personas)

1. **Người tiêu dùng (End-consumer):**
   - *Nhu cầu:* Muốn biết nhanh ưu và nhược điểm của dòng điện thoại dự định mua mà không phải lội qua 500 reviews.
   - *Hành vi:* Dán link sản phẩm hoặc xem trực tiếp dashboard tóm tắt điểm mạnh (màn hình 90% khen, pin 60% chê).
2. **Nhà quản lý kinh doanh / Product Marketer:**
   - *Nhu cầu:* So sánh điểm mạnh/yếu của sản phẩm mình đang bán so với đối thủ cùng phân khúc.
   - *Hành vi:* Xuất báo cáo xu hướng đánh giá theo thời gian.
3. **Kỹ sư / Giảng viên hướng dẫn (Evaluator):**
   - *Nhu cầu:* Kiểm tra mã nguồn, pipeline tái lập thực nghiệm, độ trễ và độ tin cậy của thuật toán.

---

## 4. Phạm vi bài toán & Định nghĩa khía cạnh (Scope & Taxonomy)

### 4.1. Danh mục khía cạnh (10 Aspect Categories)
Dựa trên chuẩn dữ liệu UIT-ViSFD:
1. `SCREEN`: Màn hình, độ sáng, tần số quét 120Hz, độ phân giải, độ sắc nét.
2. `CAMERA`: Ảnh chụp, quay video, camera selfie, chụp đêm, góc rộng.
3. `BATTERY`: Dung lượng pin, độ hao pin, tốc độ sạc, củ sạc.
4. `PERFORMANCE`: Tốc độ xử lý, chip, chơi game, lag/giật, đa nhiệm.
5. `STORAGE`: Bộ nhớ trong, dung lượng RAM, thẻ nhớ ngoài.
6. `DESIGN`: Thiết kế ngoại quan, vật liệu, cảm giác cầm nắm, màu sắc.
7. `PRICE`: Mức giá, chương trình khuyến mãi, giá trị so với số tiền bỏ ra.
8. `FEATURES`: Tính năng đặc thù (vân tay dưới màn hình, loa ngoài, kháng nước, OS).
9. `GENERAL`: Nhận xét chung toàn diện về máy mà không chỉ rõ bộ phận.
10. `SER&ACC`: Dịch vụ bán hàng, bảo hành, đóng gói, thái độ nhân viên, phụ kiện đi kèm.

### 4.2. Nhãn cảm xúc (Polarities)
Mỗi khía cạnh nhận 1 trong 4 trạng thái:
- `None` (0): Không đề cập trong câu.
- `Positive` (1): Khen, đánh giá tích cực.
- `Neutral` (2): Trung lập, nêu thông số thuần túy hoặc vừa khen vừa chê cân bằng.
- `Negative` (3): Chê, thất vọng, phản ánh lỗi.

---

## 5. Yêu cầu tính năng (Functional Requirements)

### Module 1: Data Processing & Crawler
- **FR1.1 - Crawler:** Thu thập review từ các website bán lẻ (CellphoneS, TGDĐ) theo mã sản phẩm hoặc URL.
- **FR1.2 - Text Cleaning:**
  - Chuẩn hóa chữ hoa/chữ thường, xóa ký tự rác, khoảng trắng thừa.
  - Chuẩn hóa teencode & từ viết tắt công nghệ (vd: *cam $\rightarrow$ camera*, *pin trâu $\rightarrow$ pin tốt*).
- **FR1.3 - Word Segmentation:** Tách từ tiếng Việt bằng `pyvi` hoặc `VnCoreNLP` để tương thích cấu trúc đầu vào của PhoBERT.

### Module 2: Model Inference & Serving
- **FR2.1 - Single Prediction:** Cung cấp REST API nhận vào chuỗi văn bản và trả về JSON danh sách các khía cạnh kèm cảm xúc tương ứng.
- **FR2.2 - Batch Prediction:** Nhận mảng văn bản (tối đa 200 items) và trả về danh sách kết quả tổng hợp.
- **FR2.3 - ONNX Runtime Acceleration:** Chuyển đổi mô hình PyTorch sang ONNX để phục vụ suy luận nhanh trên CPU thông thường.

### Module 3: Frontend Dashboard & Analytics
- **FR3.1 - Interactive Playground:** Ô nhập liệu văn bản tự do để người dùng thử nghiệm dự đoán theo thời gian thực (hiển thị tag màu: Xanh = Positive, Xám = Neutral, Đỏ = Negative).
- **FR3.2 - Product Review Summary:**
  - Biểu đồ mạng nhện (Radar Chart) thể hiện điểm số hài lòng trên 10 khía cạnh của một sản phẩm.
  - Tỷ lệ phần trăm Positive / Neutral / Negative cho từng bộ phận.
- **FR3.3 - Filter by Aspect:** Cho phép người dùng bấm vào khía cạnh "Pin" để lọc ra toàn bộ các bình luận phàn nàn hoặc khen về pin.

---

## 6. Yêu cầu phi chức năng (Non-Functional Requirements)

### 6.1. Hiệu năng & Tối ưu (Performance)
- **Response Time:** Thời gian phản hồi cho API đơn lẻ $< 300\text{ ms}$ ở tải thông thường.
- **Resource Footprint:** Bộ nhớ RAM khi chạy service trên server $\le 2\text{ GB}$.

### 6.2. Tính khả chuyển & Khả năng triển khai (Deployability)
- Toàn bộ backend và frontend được đóng gói bằng **Docker & Docker Compose**.
- Cung cấp script một lệnh chạy (`run.sh` / `docker compose up`) để hội đồng có thể nghiệm thu nhanh chóng.

### 6.3. Độ tin cậy & Xử lý lỗi (Reliability & Logging)
- Khi đầu vào rỗng, chứa toàn icon hoặc ngôn ngữ không phải tiếng Việt, hệ thống trả về thông báo lỗi thân thiện (`400 Bad Request`) thay vì lỗi sập server (`500`).

---

## 7. Kiến trúc kỹ thuật đề xuất (Technical Architecture)

```
[ Web Client / Dashboard ] 
       │  (HTTP / JSON)
       ▼
[ FastAPI Backend ]
       │
  ┌────┴────────────────────────┐
  ▼                             ▼
[ Preprocessor ]         [ Database / Cache ]
(Clean + Segment)        (SQLite / PostgreSQL)
  │
  ▼
[ ONNX Runtime Engine ]
(PhoBERT Multi-head Backbone)
  │
  ▼
[ Post-processor & Aggregator ] ──► Trả về kết quả JSON
```

- **Ngôn ngữ & Framework:** Python 3.10+, PyTorch, Hugging Face Transformers, FastAPI.
- **Frontend:** Streamlit (cho bản demo nhanh của đồ án) hoặc React/Next.js + TailwindCSS (cho bản hoàn thiện).
- **Format Model:** `.onnx` / PyTorch `.pt`.

---

## 8. Lộ trình thực hiện đồ án (Implementation Roadmap)

| Giai đoạn | Thời gian | Hạng mục công việc chính | Deliverables |
| :--- | :--- | :--- | :--- |
| **Giai đoạn 1** | Tuần 1 - 2 | Thu thập dữ liệu UIT-ViSFD, làm sạch, viết pipeline tokenizer | Dataset clean, EDA notebook |
| **Giai đoạn 2** | Tuần 3 - 5 | Thiết kế kiến trúc PhoBERT ABSA, huấn luyện, fine-tuning loss | Checkpoints mô hình, bảng so sánh F1 |
| **Giai đoạn 3** | Tuần 6 - 7 | Tối ưu mô hình (Export ONNX, Benchmark độ trễ), viết FastAPI | REST API & Swagger docs |
| **Giai đoạn 4** | Tuần 8 - 9 | Xây dựng Dashboard hiển thị trực quan dữ liệu | Giao diện web hoàn chỉnh |
| **Giai đoạn 5** | Tuần 10 | Viết báo cáo thuyết minh đồ án, slide bảo vệ | Báo cáo hoàn chỉnh, Slide thuyết trình |

---

## 9. Quản trị rủi ro (Risk Management)

| Rủi ro tiềm ẩn | Mức độ | Biện pháp giảm thiểu |
| :--- | :--- | :--- |
| **Overfitting do dữ liệu mất cân bằng (nhãn None quá nhiều)** | Cao | Sử dụng Focal Loss hoặc gán Class Weights trong CrossEntropyLoss; downsample nhãn None. |
| **Tốc độ inference chậm khi demo trên máy tính cá nhân** | Trung bình | Dùng PhoBERT-base (thay vì PhoBERT-large), lượng tử hóa INT8 và dùng ONNX Runtime. |
| **Lỗi out-of-memory (OOM) khi train trên Google Colab** | Trung bình | Giảm batch size xuống 16/32 kết hợp kỹ thuật Gradient Accumulation. |