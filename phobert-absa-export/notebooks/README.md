# Thư mục Thực nghiệm, Notebooks & Tài liệu Thiết kế (`phobert-absa-export/notebooks/`)

Thư mục này lưu trữ toàn bộ mã nguồn huấn luyện, kết quả đánh giá mô hình, biểu đồ phân tích và tài liệu đặc tả sản phẩm cho hệ thống **Phân tích cảm xúc theo khía cạnh (ABSA) đối với đánh giá smartphone tiếng Việt sử dụng PhoBERT**.

## Cấu trúc thư mục

```text
phobert-absa-export/notebooks/
├── README.md
├── 01_absa_phobert_training.ipynb              # Notebook Colab huấn luyện & đánh giá PhoBERT ABSA
├── 02_spam_filter_training.ipynb               # Notebook Colab EDA, huấn luyện & đánh giá bộ lọc Spam
├── scripts/
│   ├── absa_phobert.py                         # Mã nguồn Python xuất từ 01_absa_phobert_training.ipynb
│   └── spam.py                                 # Mã nguồn Python xuất từ 02_spam_filter_training.ipynb
├── figures/
│   ├── absa_confusion_matrix.png               # Ma trận nhầm lẫn PhoBERT ABSA trên tập Test (6,722 mẫu)
│   ├── spam_eda_distribution.png               # Phân bố nhãn & độ dài bình luận trong ViSpamReviews
│   ├── spam_model_comparison_pr_curve.png      # So sánh 3 mô hình ML & đường cong Precision-Recall
│   └── spam_confusion_matrix.png               # Ma trận nhầm lẫn Hybrid Spam Filter trên Test (1,985 mẫu)
└── docs/
    ├── prd_he_thong_absa_danh_gia_smartphone_tieng_viet.md  # Product Requirements Document (PRD)
    └── experiment_results.md                   # Bảng tổng hợp thông số & kết quả thực nghiệm chi tiết
```

## Tóm tắt kết quả thực nghiệm chính

- **Mô hình PhoBERT ABSA (`vinai/phobert-base-v2`, 3 nhãn cảm xúc):**
  - Tập dữ liệu: `23,872` Train / `3,316` Dev / `6,722` Test.
  - Kết quả trên tập Test: **Accuracy = `0.9055`**, **Macro F1-Score = `0.8477`** (vượt ngưỡng mục tiêu `>= 0.78` trong PRD).
- **Bộ lọc Spam/Đánh giá ảo (Hybrid Rule-based + TF-IDF Logistic Regression):**
  - Tập dữ liệu: `visolex/ViSpamReviews` (`19,847` mẫu sạch sau lọc trùng).
  - Kết quả trên tập Test (`1,985` mẫu, `threshold = 0.5471`): **Accuracy = `0.8680`**, **Macro F1-Score = `0.8340`**, **F1 lớp Spam = `0.7587`**.

Xem chi tiết toàn bộ bảng số liệu và phân tích tại [docs/experiment_results.md](./docs/experiment_results.md) và đặc tả sản phẩm tại [docs/prd_he_thong_absa_danh_gia_smartphone_tieng_viet.md](./docs/prd_he_thong_absa_danh_gia_smartphone_tieng_viet.md).

> **Lưu ý về trọng số mô hình:** Trọng số hoàn chỉnh đang phục vụ suy luận thực tế (`model.safetensors`, `spam_filter.joblib`, `spam_config.json` cùng các file tokenizer) được lưu tập trung tại `phobert-absa-local/model/` để tránh nhân bản file nhị phân nặng trong thư mục `notebooks/`.
