# Tổng hợp Kết quả Thực nghiệm (Experiment Results)

Tài liệu này tổng hợp đầy đủ các thông số, dữ liệu và kết quả thực nghiệm được trích xuất trực tiếp từ 2 notebook huấn luyện trên Google Colab trong thư mục `phobert-absa-export/notebooks/`.

---

## Phần 1 — Mô hình ABSA PhoBERT (`01_absa_phobert_training.ipynb`)

### 1.1. Môi trường & Kiến trúc mô hình
- **Môi trường huấn luyện:** Google Colab, GPU `Tesla T4`, PyTorch `2.14.1+cu130`, Transformers `5.22.1`, Datasets `4.8.5`, Evaluate `0.4.6`, Accelerate `1.15.0`.
- **Backbone & Kiến trúc:** `vinai/phobert-base-v2` (`RobertaForSequenceClassification`).
- **Số nhãn cảm xúc (`num_labels = 3`):** `0: Negative`, `1: Neutral`, `2: Positive`.
- **Special Tokens bổ sung:** `[ASPECT]`, `[TEXT]` (kích thước từ vựng sau mở rộng: `vocab_size = 64,003`).
- **Độ dài chuỗi tối đa (`max_length`):** `128`.

### 1.2. Dữ liệu huấn luyện & kiểm thử
Nguồn dữ liệu đã định dạng theo cặp `[ASPECT] <KHÍA_CẠNH> [TEXT] <BÌNH_LUẬN>` gồm 3 tập (`train_model.csv`, `dev_model.csv`, `test_model.csv`), không có mẫu thiếu nhãn (`NaN = 0`):

| Tập dữ liệu | Tổng số mẫu | Positive | Negative | Neutral |
| :--- | :---: | :---: | :---: | :---: |
| **Train** (`train_model.csv`) | `23,872` | `13,505` | `7,464` | `2,903` |
| **Dev** (`dev_model.csv`) | `3,316` | `1,924` | `1,011` | `381` |
| **Test** (`test_model.csv`) | `6,722` | `3,695` | `2,210` | `817` |
| **Tổng cộng** | **`33,910`** | **`19,124`** | **`10,685`** | **`4,101`** |

### 1.3. Cấu hình huấn luyện (Hyperparameters)
- `num_train_epochs`: `3`
- `per_device_train_batch_size` / `eval_batch_size`: `16`
- `learning_rate`: `2e-5`
- `weight_decay`: `0.01`
- `fp16`: `True`
- `seed`: `42`
- `eval_strategy` / `save_strategy`: `epoch`
- `metric_for_best_model`: `f1_macro` (`load_best_model_at_end = True`)
- **Thời gian huấn luyện:** `549.31s` (~9 phút 09 giây) — `train_loss` trung bình cuối: `0.3428`.

### 1.4. Diễn biến huấn luyện theo Epoch (trên tập Dev)

| Epoch | Training Loss | Validation Loss | Accuracy | Precision Macro | Recall Macro | F1 Macro |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1** | `0.4136` | `0.3390` | `0.8815` | `0.8446` | `0.7797` | `0.8028` |
| **2** | `0.2898` | `0.3232` | `0.8963` | `0.8379` | `0.8165` | `0.8254` |
| **3** | `0.2019` | `0.3400` | `0.9026` | `0.8434` | `0.8336` | `0.8382` |

### 1.5. Kết quả đánh giá trên tập Test (`6,722` mẫu)
- **Tổng quan:** `eval_loss = 0.3012`, `Accuracy = 0.9055`, `Precision Macro = 0.8524`, `Recall Macro = 0.8436`, **`F1 Macro = 0.8477`** (vượt mục tiêu đề ra trong PRD là `>= 0.78`), `Weighted F1 = 0.9045`.

| Lớp cảm xúc | Precision | Recall | F1-Score | Support |
| :--- | :---: | :---: | :---: | :---: |
| **Negative** | `0.9165` | `0.9335` | `0.9249` | `2,210` |
| **Neutral** | `0.6995` | `0.6524` | `0.6751` | `817` |
| **Positive** | `0.9412` | `0.9448` | `0.9430` | `3,695` |
| **Accuracy** | — | — | **`0.9055`** | **`6,722`** |
| **Macro Avg** | `0.8524` | `0.8436` | **`0.8477`** | `6,722` |
| **Weighted Avg** | `0.9037` | `0.9055` | `0.9045` | `6,722` |

![ABSA Confusion Matrix](../figures/absa_confusion_matrix.png)

> **Ghi chú:** Kết quả trong notebook hiện được đánh giá theo 3 lớp cảm xúc trên toàn tập Test (`6,722` mẫu). Nếu cần bảng chỉ số F1 tách riêng cho từng khía cạnh trong 10 khía cạnh (`SCREEN`, `CAMERA`, `BATTERY`, `PERFORMANCE`, `STORAGE`, `DESIGN`, `PRICE`, `FEATURES`, `GENERAL`, `SER&ACC`) để bổ sung vào báo cáo tổng kết, chỉ cần chạy lại bước đánh giá trên file `test_model.csv` có nhóm theo chuỗi khía cạnh đứng sau token `[ASPECT]`.

---

## Phần 2 — Bộ lọc Spam / Đánh giá ảo (`02_spam_filter_training.ipynb`)

### 2.1. Dữ liệu & Tiền xử lý
- **Bộ dữ liệu:** `visolex/ViSpamReviews` (Hugging Face).
- **Làm sạch dữ liệu:** Tổng cộng `19,870` dòng ban đầu, không có dòng thiếu text/label (`NaN = 0`), loại bỏ `23` dòng trùng lặp văn bản $\rightarrow$ **`19,847` mẫu sạch**.
- **Phân bố nhãn:** `Clean (0): 14,600` (`73.6%`), `Spam/Fake (1): 5,247` (`26.4%`).
- **Chia tập Stratified (80 / 10 / 10, `seed = 42`):**
  - **Train:** `15,877` mẫu (tỷ lệ Spam: `26.4%`)
  - **Validation:** `1,985` mẫu (tỷ lệ Spam: `26.4%`)
  - **Test:** `1,985` mẫu (tỷ lệ Spam: `26.4%`)

![Spam EDA Distribution](../figures/spam_eda_distribution.png)

### 2.2. Hiệu quả tầng Rule-based Pre-filter
- Tổng số mẫu bị chặn bởi tầng luật cứng trên toàn bộ `19,847` mẫu: **`607` mẫu (`3.06%`)**.
- Chỉ số riêng tầng Rule-based (lớp Spam): `Precision = 0.7595`, `Recall = 0.0879`.
- Phân bố lý do bị chặn:
  - `contains_url`: `187`
  - `coin_farming_template`: `150`
  - `excessive_char_repetition`: `78`
  - `only_symbols_or_digits`: `71`
  - `contains_phone`: `61`
  - `excessive_word_repetition`: `58`
  - `contact_or_ad_spam`: `2`

### 2.3. So sánh 3 mô hình ML trên tập Validation
Các mô hình sử dụng `FeatureUnion` kết hợp **TF-IDF Word `(1, 2)`** và **TF-IDF Char `char_wb (3, 5)`**:

| Mô hình | Val Accuracy | Val Precision (Spam) | Val Recall (Spam) | Val F1 (Spam) | Val Macro F1 | Val PR-AUC | Train Time (s) | Latency (ms/câu) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`LogisticRegression`** *(được chọn)* | `0.8620` | `0.7269` | `0.7657` | **`0.7458`** | **`0.8255`** | **`0.8360`** | `7.44` | **`4.32`** |
| `LinearSVC_Calibrated` | `0.8700` | `0.8186` | `0.6533` | `0.7267` | `0.8207` | `0.8265` | `9.31` | `10.83` |
| `RandomForest` | `0.8544` | `0.7543` | `0.6667` | `0.7078` | `0.8054` | `0.8084` | `35.34` | `64.84` |

![Spam Model Comparison and PR Curve](../figures/spam_model_comparison_pr_curve.png)

### 2.4. Tinh chỉnh ngưỡng & Kết quả Hybrid trên tập Test (`1,985` mẫu)
- **Ngưỡng quyết định tối ưu F1 trên tập Validation:** `threshold = 0.5471`.
- **Kết quả hệ thống kết hợp (`LogisticRegression + Rule-based`, `thresh = 0.5471`) trên tập Test:**

| Lớp | Precision | Recall | F1-Score | Support |
| :--- | :---: | :---: | :---: | :---: |
| **Clean (0)** | `0.9206` | `0.8979` | `0.9092` | `1,460` |
| **Spam/Fake (1)** | `0.7344` | `0.7848` | `0.7587` | `525` |
| **Accuracy** | — | — | **`0.8680`** | **`1,985`** |
| **Macro Avg** | `0.8275` | `0.8414` | **`0.8340`** | `1,985` |
| **Weighted Avg** | `0.8714` | `0.8680` | `0.8694` | `1,985` |

- **Phân tích lỗi (Error Analysis):** `149` mẫu False Positive (đánh giá thật bị chặn nhầm) và `113` mẫu False Negative (spam bị lọt qua bộ lọc).

![Spam Confusion Matrix](../figures/spam_confusion_matrix.png)
