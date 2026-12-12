-- Preserve the storefront's existing promotion settings when the admin has not saved a configuration yet.
INSERT INTO "DynamicComponent" ("id", "code", "type", "name", "content", "isActive", "updatedAt")
VALUES (
    gen_random_uuid()::text,
    'product-promotion',
    'product-promotion',
    'Product Page Promotions',
    $promotion$
    {
      "defaults": {
        "enabled": true,
        "stickyBar": true,
        "cartDrawer": true,
        "bundleUpgrade": true,
        "defaultVariant": "first"
      },
      "products": [
        {
          "slug": "mieng-dan-nhu-hoa-tron",
          "settings": {
            "defaultVariant": "first",
            "galleryLeadImage": 1,
            "intro": "Mỏng nhẹ dưới áo ôm, bám chắc khi vận động và êm dịu trên da.",
            "returnPolicy": "Hỗ trợ đổi trả trong 7 ngày với sản phẩm lỗi, giao sai hoặc thiếu hàng. Sản phẩm cần còn nguyên vẹn và chưa qua sử dụng.\nVui lòng quay video mở hàng có mã vận đơn để Auria hỗ trợ nhanh nhất.",
            "comparison": {
              "title": "Chọn miếng dán phù hợp với trang phục của bạn",
              "rows": [
                {"label": "Phần viền", "auria": "Mép viền siêu mỏng, hạn chế hằn dưới áo ôm", "alternative": "Kiểm tra độ dày của viền nếu bạn hay mặc vải mỏng."},
                {"label": "Chất liệu", "auria": "100% silicone, keo sinh học", "alternative": "Xem thông tin chất liệu và loại keo trước khi mua."},
                {"label": "Độ bám", "auria": "Kháng nước và mồ hôi", "alternative": "Kiểm tra khả năng kháng nước và mồ hôi của từng mẫu."},
                {"label": "Dùng lại", "auria": "Có thể tái sử dụng khi vệ sinh đúng cách", "alternative": "Xem hướng dẫn vệ sinh và tái sử dụng của từng mẫu."}
              ]
            }
          }
        },
        {
          "slug": "mieng-dan-nhu-hoa-thong-hoi-loc-xoay",
          "settings": {
            "galleryLeadImage": 5,
            "intro": "Silicone siêu mỏng với lỗ thoáng khí.",
            "benefits": [],
            "returnPolicy": "Hỗ trợ đổi trả trong 7 ngày với sản phẩm lỗi, giao sai hoặc thiếu hàng. Sản phẩm cần còn nguyên vẹn và chưa qua sử dụng."
          }
        },
        {
          "slug": "mieng-dan-nhu-hoa-nhiet-tu-than",
          "settings": {
            "returnPolicy": "Hỗ trợ đổi trả trong 7 ngày với sản phẩm lỗi, giao sai hoặc thiếu hàng. Sản phẩm cần còn nguyên vẹn và chưa qua sử dụng."
          }
        }
      ]
    }
    $promotion$::jsonb,
    true,
    CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;
