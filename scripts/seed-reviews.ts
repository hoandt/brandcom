import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

type SeedReviewer = {
  email: string;
  name: string;
};

type SeedReviewItem = {
  reviewerIndex: number;
  rating: number;
  title: string;
  body: string;
  daysAgo: number;
  verified?: boolean;
  helpfulVotes?: number;
};

const REVIEWERS: SeedReviewer[] = [
  { email: "seed.reviewer.01@auria.local", name: "khanh2179" },
  { email: "seed.reviewer.02@auria.local", name: "linhluong858" },
  { email: "seed.reviewer.03@auria.local", name: "quynh580" },
  { email: "seed.reviewer.04@auria.local", name: "Ngọc Anh" },
  { email: "seed.reviewer.05@auria.local", name: "Thảo Vy" },
  { email: "seed.reviewer.06@auria.local", name: "Minh Thư" },
  { email: "seed.reviewer.07@auria.local", name: "Bảo Ngọc" },
  { email: "seed.reviewer.08@auria.local", name: "Phương Linh" },
  { email: "seed.reviewer.09@auria.local", name: "Hà My" },
  { email: "seed.reviewer.10@auria.local", name: "Khánh Linh" },
  { email: "seed.reviewer.11@auria.local", name: "Trâm Anh" },
  { email: "seed.reviewer.12@auria.local", name: "Yến Nhi" },
  { email: "seed.reviewer.13@auria.local", name: "Thuỳ Dương" },
  { email: "seed.reviewer.14@auria.local", name: "Lan Chi" },
  { email: "seed.reviewer.15@auria.local", name: "Thanh Trúc" },
  { email: "seed.reviewer.16@auria.local", name: "Hồng Nhung" },
  { email: "seed.reviewer.17@auria.local", name: "Gia Hân" },
  { email: "seed.reviewer.18@auria.local", name: "Mai Phương" },
];

const REVIEWS_BY_SLUG: Record<string, SeedReviewItem[]> = {
  "ao-dan-nguc-giot-nuoc": [
    {
      reviewerIndex: 3,
      rating: 5,
      title: "Mặc đầm hở lưng cực kỳ tự tin",
      body: "Mình mua 2 cặp màu Da cup A để mặc đầm tiệc hở lưng. Dán lên ôm sát, tạo khe nhẹ tự nhiên chứ không bị giả, đi tiệc từ tối tới khuya ra mồ hôi vẫn bám chắc không xê dịch.",
      daysAgo: 2,
      helpfulVotes: 6,
    },
    {
      reviewerIndex: 4,
      rating: 5,
      title: "Dán chắc, không bị lộ viền dưới áo mỏng",
      body: "Phần viền mỏng tiệp da lắm, mặc áo thun body trắng cũng không thấy hằn. Gói hàng kín đáo, giao Grab trong ngày rất nhanh.",
      daysAgo: 5,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 5,
      rating: 5,
      title: "Đã mua lại lần 2, chất silicone mềm mịn",
      body: "Trước mình dùng loại rẻ bị ngứa đỏ da, chuyển qua Auria thì êm hẳn, tháo ra không đau rát. Rửa nước sạch phơi khô dán lại được nhiều lần lắm.",
      daysAgo: 11,
      helpfulVotes: 5,
    },
    {
      reviewerIndex: 6,
      rating: 4,
      title: "Ôm đẹp, nên chọn đúng cup để nâng tốt hơn",
      body: "Keo bám tốt, chất dày dặn. Mình cup A mà lúc đầu đặt nhầm B hơi dư chút, đổi sang A thì vừa in. Shop tư vấn nhiệt tình.",
      daysAgo: 16,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 7,
      rating: 5,
      title: "Màu trong mặc đồ sáng rất hợp",
      body: "Thử mua thêm bản màu Trong mặc áo yếm lụa, lên form gọn và nhẹ người, không bị nặng ngực như mấy loại cũ mình từng mua.",
      daysAgo: 24,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 8,
      rating: 5,
      title: "Đi chụp ảnh cưới cả ngày không rớt",
      body: "Chụp ngoại trời nắng nóng từ sáng tới chiều mà áo dán vẫn chắc nịch, không bị tuột hay bí da. Quá xứng đáng với giá tiền!",
      daysAgo: 35,
      helpfulVotes: 7,
    },
    {
      reviewerIndex: 9,
      rating: 5,
      title: "Mua combo 3 cặp tiết kiệm hơn hẳn",
      body: "Mình hay mặc đầm hai dây nên lấy luôn combo để thay phiên dùng. Hộp đựng gọn gàng, mang đi du lịch tiện lắm.",
      daysAgo: 48,
      helpfulVotes: 1,
    },
  ],
  "mieng-dan-keo-giot-nuoc-thong-hoi-loc-xoay": [
    {
      reviewerIndex: 0,
      rating: 5,
      title: "Không bị bí ngực, keo dán êm không ngứa",
      body: "Ko có nâng ngực quá nhiều nhưng cái keo khi dán không bị ngứa, chắc, và nhờ mấy lỗ thông hơi mà không bị bí ngực, không bị mồ hôi đọng. Oki nhen, lần đầu trải nghiệm rất hài lòng.",
      daysAgo: 9,
      helpfulVotes: 5,
    },
    {
      reviewerIndex: 1,
      rating: 5,
      title: "Giao hàng nhanh, dính rất chặt",
      body: "Giao hàng nhanh, đóng gói kín đáo. Miếng dán dính rất chặt, mặc cả ngày hoạt động bình thường không lo rớt, cho shop 5 sao.",
      daysAgo: 15,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 2,
      rating: 5,
      title: "Thoáng khí hơn hẳn loại trơn thông thường",
      body: "Mình lấy size M 2 cặp. Mùa nóng Sài Gòn dán loại có lỗ thông hơi lốc xoáy này đỡ hầm hơn nhiều, kéo form nhẹ tự nhiên.",
      daysAgo: 3,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 10,
      rating: 5,
      title: "Mặc áo trễ vai siêu gọn",
      body: "Độ bám tốt, phần tai kéo giúp cố định form ổn, tháo ra nhẹ nhàng không bị rát da. Sẽ ủng hộ thêm combo 3 cặp.",
      daysAgo: 22,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 11,
      rating: 4,
      title: "Thoáng và bám chắc, nhớ lau khô da trước khi dán",
      body: "Lần đầu mình thoa dưỡng thể nên hơi kém dính, lần sau lau khô da thì bám siêu chắc luôn. Lỗ thông hơi mặc rất dễ chịu.",
      daysAgo: 31,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 12,
      rating: 5,
      title: "Rất ưng chất liệu silicone mềm",
      body: "Nhẹ tênh như không dán, mặc đi làm cả 8 tiếng không bị khó chịu hay hằn viền áo. Đáng mua nha mọi người.",
      daysAgo: 44,
      helpfulVotes: 2,
    },
  ],
  "mieng-dan-nhu-hoa-thong-hoi": [
    {
      reviewerIndex: 3,
      rating: 5,
      title: "Siêu thoáng, mặc mùa hè cực thích",
      body: "Dán lên nhẹ tênh, có lỗ thông hơi nên đi ngoài trời nóng cũng không bị đọng mồ hôi hay ngứa. Mình mua hẳn combo 3 cặp dùng dần.",
      daysAgo: 4,
      helpfulVotes: 5,
    },
    {
      reviewerIndex: 5,
      rating: 5,
      title: "Che phủ tốt, không lộ dưới áo thun trắng",
      body: "Màu tiệp da tự nhiên, viền mỏng mịn nên mặc áo ôm sát không bị cộm. Giao hàng siêu nhanh và gói tên sản phẩm kín đáo.",
      daysAgo: 12,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 8,
      rating: 5,
      title: "Tái sử dụng được nhiều lần",
      body: "Mình dùng hơn chục lần rồi mà độ bám vẫn còn tốt lắm, chỉ cần rửa nhẹ nước sạch rồi úp lại miếng film bảo vệ là được.",
      daysAgo: 21,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 13,
      rating: 4,
      title: "Dễ chịu, bám ổn định cả ngày",
      body: "Chất mềm êm da, không bị rát khi gỡ. Đi tập pilates hay mặc áo croptop đều yên tâm.",
      daysAgo: 33,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 14,
      rating: 5,
      title: "Mua ở Watsons rồi đặt thêm trên web",
      body: "Trước mình mua dùng thử ở Watsons thấy ưng quá nên lên web đặt combo cho rẻ hơn. Chất lượng chuẩn xịn như nhau.",
      daysAgo: 47,
      helpfulVotes: 6,
    },
  ],
  "mieng-dan-nhu-hoa-nhiet-tu-than": [
    {
      reviewerIndex: 4,
      rating: 5,
      title: "Không keo nên da nhạy cảm dùng cực êm",
      body: "Da mình rất dễ kích ứng với keo nhưng loại nhiệt tự thân này dán cả ngày hoàn toàn không đỏ ngứa. Tháo ra nhẹ như không.",
      daysAgo: 3,
      helpfulVotes: 6,
    },
    {
      reviewerIndex: 6,
      rating: 5,
      title: "Tiệp da xuất sắc, mặc đồ ôm cực kỳ tự nhiên",
      body: "Ấn giữ khoảng 10 giây cho ấm là bám sát vào da luôn, viền siêu mỏng không thấy ranh giới dưới áo lụa mỏng.",
      daysAgo: 10,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 9,
      rating: 4,
      title: "Mặc áo ôm sát thì bám rất tốt",
      body: "Vì không dùng keo nên phù hợp nhất với áo ôm nhẹ hoặc áo có phom vừa vặn. Cảm giác siêu nhẹ, thoải mái cả ngày.",
      daysAgo: 19,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 15,
      rating: 5,
      title: "Rửa sạch dùng lại siêu bền",
      body: "Không lo hết keo như loại thường, dùng mấy tháng rồi vẫn bám tốt như mới. Đóng gói lịch sự, giao nhanh.",
      daysAgo: 29,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 16,
      rating: 5,
      title: "Best choice cho ai thích cảm giác thả rông",
      body: "Nhẹ và mát, mặc đi cà phê hay ở nhà đều tiện. Chắc chắn sẽ mua thêm combo 2 cặp.",
      daysAgo: 41,
      helpfulVotes: 2,
    },
  ],
  "combo-2-mieng-dan-nhu-hoa-tron-10cm": [
    {
      reviewerIndex: 7,
      rating: 5,
      title: "Bản 10cm che phủ rộng, yên tâm tuyệt đối",
      body: "Mình ngực hơi đầy nên dán bản 8cm hay bị nhỏ, chuyển qua bản 10cm này che trọn vẹn và ôm tròn đẹp hơn hẳn.",
      daysAgo: 2,
      helpfulVotes: 5,
    },
    {
      reviewerIndex: 10,
      rating: 5,
      title: "Viền mỏng mịn, không bị lộ dưới váy body",
      body: "Bản to nhưng viền vát rất mỏng nên mặc đầm ôm sát vẫn phẳng phiu tự nhiên. Combo 2 cặp giá quá hợp lý.",
      daysAgo: 14,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 12,
      rating: 5,
      title: "Bám chắc cả khi đi biển, chụp hình",
      body: "Đi chơi cả ngày trời nóng mà miếng dán vẫn bám chắc, không bị bong mép. Giao hàng đóng gói che tên sản phẩm rất tinh tế.",
      daysAgo: 26,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 17,
      rating: 4,
      title: "Chất silicone dày dặn, mềm mại",
      body: "Che phủ rất tốt, không bị lộ màu. Nên vệ sinh bằng nước ấm nhẹ sau mỗi lần dùng để giữ độ dính lâu.",
      daysAgo: 38,
      helpfulVotes: 1,
    },
  ],
  "mieng-dan-giot-nuoc-tron": [
    {
      reviewerIndex: 3,
      rating: 5,
      title: "Dáng giọt nước ôm form đẹp, kéo nâng nhẹ",
      body: "Mình chọn size S combo 2 cặp, dán lên ôm gọn và nâng nhẹ rất tự nhiên khi mặc đầm cổ V sâu.",
      daysAgo: 6,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 8,
      rating: 5,
      title: "Keo bám tốt, tháo ra không đau",
      body: "Dán đi tiệc cưới cả buổi tối nhảy múa thoải mái không bị tuột. Chất mềm mịn dễ chịu lắm.",
      daysAgo: 17,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 11,
      rating: 4,
      title: "Mịn đẹp, che phủ gọn gàng",
      body: "Mặc áo lụa hai dây rất hợp, không lộ viền. Giao hàng nhanh, hộp đựng gọn sạch sẽ.",
      daysAgo: 28,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 14,
      rating: 5,
      title: "Đã mua lại nhiều lần",
      body: "Dùng ổn định, giữ form tốt hơn mấy loại miếng tròn nhỏ. Rất hài lòng với chất lượng của Auria.",
      daysAgo: 42,
      helpfulVotes: 2,
    },
  ],
  "mieng-dan-keo-tai-tho": [
    {
      reviewerIndex: 4,
      rating: 5,
      title: "Kéo nâng rõ, mặc áo cổ sâu siêu đẹp",
      body: "Phần tai thỏ kéo lên rất dễ chỉnh, giúp ngực gọn và cao hơn thấy rõ mà không cần mặc áo lót có gọng.",
      daysAgo: 7,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 9,
      rating: 5,
      title: "Bám chắc, cắt tỉa phần tai theo dáng áo tiện",
      body: "Mình mặc đầm cúp ngực nên cắt nhẹ phần đầu tai thỏ đi là vừa đẹp không bị lộ. Keo chắc lắm nha.",
      daysAgo: 18,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 13,
      rating: 4,
      title: "Màu da tự nhiên, dễ dán",
      body: "Lần đầu dán hơi lóng ngóng chút nhưng quen tay rồi dán rất nhanh. Ôm chắc và thoải mái.",
      daysAgo: 30,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 16,
      rating: 5,
      title: "Đi tiệc cả tối vẫn giữ form tốt",
      body: "Giao nhanh, đóng gói kín đáo. Dùng đi tiệc rất tự tin, không lo bị tuột.",
      daysAgo: 45,
      helpfulVotes: 2,
    },
  ],
  "mieng-dan-keo-tai-tho-cao-cap": [
    {
      reviewerIndex: 5,
      rating: 5,
      title: "Bản cao cấp mềm và bám chắc hơn hẳn",
      body: "Mình chọn bản thông hơi, chất silicone xịn mịn, kéo nâng rất chắc tay mà da vẫn thoáng không bị hầm.",
      daysAgo: 5,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 7,
      rating: 5,
      title: "Giữ form tốt cho cả người ngực hơi trễ",
      body: "Kéo lên nhìn gọn gàng tự nhiên lắm, mặc áo hai dây hay đầm hở lưng đều đẹp. Đáng tiền!",
      daysAgo: 15,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 12,
      rating: 5,
      title: "Tái sử dụng nhiều lần vẫn chắc keo",
      body: "Bản cao cấp này keo bền thật sự, mình dùng đi chơi mấy chuyến rồi mà vẫn bám như mới.",
      daysAgo: 27,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 15,
      rating: 4,
      title: "Đẹp, nên lau sạch mồ hôi trước khi dán",
      body: "Chất lượng rất ổn, dán đúng cách thì bám nguyên ngày. Shop giao hàng nhanh và gói kín đáo.",
      daysAgo: 39,
      helpfulVotes: 1,
    },
  ],
  "mieng-dan-keo-bo-tron": [
    {
      reviewerIndex: 6,
      rating: 5,
      title: "Dáng bo tròn ôm gọn, không lộ mép",
      body: "Bản thông hơi dán rất êm, phần bo tròn mềm mại nên mặc áo thun ôm không bị cộm góc.",
      daysAgo: 8,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 10,
      rating: 5,
      title: "Nâng nhẹ tự nhiên, đi làm mặc cả ngày thoải mái",
      body: "Keo bám tốt nhưng tháo ra không rát da. Mình hay mặc áo trễ vai đi làm dùng loại này rất tiện.",
      daysAgo: 20,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 14,
      rating: 4,
      title: "Nhẹ và dễ dùng",
      body: "Chất silicone mềm, dễ vệ sinh. Đóng gói lịch sự, giao nhanh.",
      daysAgo: 34,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 17,
      rating: 5,
      title: "Rất ưng bản thông hơi",
      body: "Không bị bí da khi trời nóng, bám chắc và giữ form ổn định suốt cả buổi.",
      daysAgo: 46,
      helpfulVotes: 2,
    },
  ],
  "mieng-dan-keo-tam-giac": [
    {
      reviewerIndex: 3,
      rating: 5,
      title: "Hợp với áo cổ yếm và áo khoét sâu",
      body: "Dáng tam giác gọn gàng nên mặc mấy mẫu áo cổ yếm hay cut-out không hề bị lộ viền. Rất ưng!",
      daysAgo: 9,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 8,
      rating: 5,
      title: "Màu trong đẹp, bám chắc",
      body: "Dán lên nhẹ tênh, kéo nâng vừa phải tự nhiên. Giao Grab nhận trong 1 tiếng quá tiện.",
      daysAgo: 21,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 11,
      rating: 4,
      title: "Gọn nhẹ, dễ mang đi du lịch",
      body: "Chất mềm êm, màu da tiệp tự nhiên. Dùng xong rửa nước sạch là tái sử dụng ngon lành.",
      daysAgo: 33,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 16,
      rating: 5,
      title: "Cứu cánh cho đồ hở vai hở lưng",
      body: "Không lo tụt hay lộ dây áo, bám chắc cả buổi tối đi tiệc.",
      daysAgo: 43,
      helpfulVotes: 1,
    },
  ],
  "mieng-dan-bikini": [
    {
      reviewerIndex: 4,
      rating: 5,
      title: "Đi biển bơi lội thoải mái không lo rớt",
      body: "Mình đi Phú Quốc mặc bikini 2 mảnh dán loại này xuống nước vẫn bám chắc, không hề bị bong hay hằn viền.",
      daysAgo: 5,
      helpfulVotes: 5,
    },
    {
      reviewerIndex: 7,
      rating: 5,
      title: "Chống nước tốt, rất yên tâm khi mặc đồ bơi",
      body: "Combo 3 cặp dùng cho cả chuyến du lịch quá tiện. Nhẹ, ôm sát và không bị lộ dưới vải đồ bơi mỏng.",
      daysAgo: 16,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 12,
      rating: 4,
      title: "Mỏng nhẹ, che phủ tự nhiên",
      body: "Size vừa vặn, bám tốt ngay cả khi ướt nước. Đóng gói kín đáo, giao nhanh.",
      daysAgo: 29,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 15,
      rating: 5,
      title: "Sẽ mua lại cho chuyến đi biển tới",
      body: "Lần đầu dùng miếng dán bikini mà ưng quá chừng, không bị cộm hay khó chịu khi di chuyển.",
      daysAgo: 40,
      helpfulVotes: 1,
    },
  ],
  "mieng-dan-bap-chan": [
    {
      reviewerIndex: 5,
      rating: 5,
      title: "Chân nhìn thẳng và cân đối hơn hẳn",
      body: "Mình bị bắp chân hơi cong nhẹ, dán vào rồi mặc quần tất mỏng hoặc váy dài nhìn chân thẳng tắp tự nhiên cực kỳ.",
      daysAgo: 6,
      helpfulVotes: 5,
    },
    {
      reviewerIndex: 9,
      rating: 5,
      title: "Bám chắc, đi lại cả ngày không bị xô lệch",
      body: "Chất silicone mềm mịn giống da thật, ôm sát bắp chân nên bước đi hoàn toàn tự nhiên, không bị cộm.",
      daysAgo: 18,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 13,
      rating: 4,
      title: "Tự nhiên khi đi cùng quần tất da",
      body: "Màu da khá tiệp, kết hợp thêm vớ da mỏng nữa là nhìn không ai nhận ra luôn. Rất đáng thử!",
      daysAgo: 31,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 17,
      rating: 5,
      title: "Giải pháp hay cho ai tự ti dáng chân",
      body: "Dễ dán, dễ vệ sinh, đi chụp ảnh cưới hay mặc váy ngắn tự tin hơn rất nhiều.",
      daysAgo: 44,
      helpfulVotes: 2,
    },
  ],
  "mieng-dan-don-hong": [
    {
      reviewerIndex: 6,
      rating: 5,
      title: "Mặc đầm body lên dáng đồng hồ cát siêu mê",
      body: "Mình bị hõm hông nên mặc đầm ôm hay bị mất dáng, dán cặp này vào tròn đầy tự nhiên liền mà không cần mặc quần độn nóng nực.",
      daysAgo: 4,
      helpfulVotes: 6,
    },
    {
      reviewerIndex: 10,
      rating: 5,
      title: "Mềm mại tự nhiên, không bị lộ viền",
      body: "Chất silicone đàn hồi tốt, viền vát mỏng nên mặc quần jean ôm hay váy body đều mịn mượt.",
      daysAgo: 15,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 14,
      rating: 4,
      title: "Bám chắc, ngồi xuống đứng lên không bị xê dịch",
      body: "Mặc đi tiệc mấy tiếng vẫn giữ vị trí tốt. Nên lau khô da trước khi dán để bám chắc nhất.",
      daysAgo: 28,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 16,
      rating: 5,
      title: "Rất hài lòng, gói hàng kín đáo",
      body: "Giao nhanh, chất lượng vượt mong đợi. Mặc áo dài hay đầm ôm nhìn vòng 3 cân đối hơn hẳn.",
      daysAgo: 39,
      helpfulVotes: 1,
    },
  ],
  "ao-dan-nguc-silicone-tang-hinh": [
    {
      reviewerIndex: 3,
      rating: 5,
      title: "Đúng nghĩa tàng hình, siêu tự nhiên",
      body: "Mặc áo lụa mỏng và đầm hở lưng không hề thấy viền. Nâng gom nhẹ nhàng, mặc cả ngày rất êm.",
      daysAgo: 5,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 8,
      rating: 5,
      title: "Keo bám siêu chắc, không gây ngứa",
      body: "Mình chọn Cup A vừa vặn, ôm sát và không bị tụt khi ra mồ hôi. Gói hàng tinh tế, giao nhanh.",
      daysAgo: 17,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 11,
      rating: 4,
      title: "Chất silicone mịn, dễ vệ sinh",
      body: "Dùng rất thích, rửa sạch phơi râm là keo bám lại như mới. Đáng mua nha.",
      daysAgo: 29,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 15,
      rating: 5,
      title: "Mặc váy cưới hay đi tiệc đều chuẩn",
      body: "Form đẹp, không bị nặng ngực. Mình đã giới thiệu cho bạn bè mua theo.",
      daysAgo: 41,
      helpfulVotes: 2,
    },
  ],
  "ao-dan-don-1cm": [
    {
      reviewerIndex: 4,
      rating: 5,
      title: "Độn 1cm vừa vặn tự nhiên, mặc hằng ngày rất ổn",
      body: "Ai thích nâng nhẹ tự nhiên không quá dày thì chọn bản 1cm này là chuẩn nhất. Nhẹ ngực và bám cực chắc.",
      daysAgo: 6,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 7,
      rating: 5,
      title: "Tạo khe đẹp, cài móc giữa chắc chắn",
      body: "Dán hai bên rồi cài móc giữa là lên form tròn trịa ngay. Mặc áo cúp ngực rất tự tin.",
      daysAgo: 19,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 12,
      rating: 4,
      title: "Mềm nhẹ, không bị lộ viền",
      body: "Màu Da tiệp tốt, mặc áo trắng không bị lộ. Giao hàng nhanh.",
      daysAgo: 32,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 17,
      rating: 5,
      title: "Dùng mấy lần rồi vẫn chắc keo",
      body: "Chất lượng ổn áp so với tầm giá, tháo ra êm không rát da.",
      daysAgo: 45,
      helpfulVotes: 2,
    },
  ],
  "combo-2-ao-dan-don-1cm": [
    {
      reviewerIndex: 5,
      rating: 5,
      title: "Mua combo 2 cái thay đổi siêu tiết kiệm",
      body: "Mình mặc đầm hở vai thường xuyên nên mua combo 2 cái dùng luân phiên cho bền keo. Form 1cm tự nhiên lắm.",
      daysAgo: 7,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 9,
      rating: 5,
      title: "Chất đẹp, giao hàng nhanh và kín đáo",
      body: "Độn nhẹ vừa phải, bám chắc cả ngày đi chơi. Mua combo được freeship nữa quá hời.",
      daysAgo: 18,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 13,
      rating: 4,
      title: "Dễ mặc, ôm gọn",
      body: "Mình chọn Cup A vừa in, lên dáng gọn gàng tự nhiên.",
      daysAgo: 30,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 16,
      rating: 5,
      title: "Rất ưng chất lượng của Auria",
      body: "Keo êm da không bị kích ứng, đóng gói sạch sẽ lịch sự.",
      daysAgo: 43,
      helpfulVotes: 1,
    },
  ],
  "ao-dan-don-3cm": [
    {
      reviewerIndex: 6,
      rating: 5,
      title: "Độn 3cm hack dáng đỉnh cao cho nàng ngực nhỏ",
      body: "Mình ngực khiêm tốn mặc đầm cúp ngực trước giờ hay bị rộng, dán em độn 3cm này vào lên form đầy đặn và tạo khe siêu mê luôn!",
      daysAgo: 3,
      helpfulVotes: 6,
    },
    {
      reviewerIndex: 10,
      rating: 5,
      title: "Dày dặn nhưng vẫn bám chắc không bị nặng tụt",
      body: "Ban đầu sợ độn 3cm sẽ nặng dễ rớt nhưng keo bám rất chắc, đi tiệc cả buổi tối vẫn giữ nguyên vị trí.",
      daysAgo: 14,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 14,
      rating: 5,
      title: "Mặc áo dài hay váy cưới cực kỳ đẹp",
      body: "Lên dáng tròn đầy tự nhiên, không bị cứng. Giao hàng nhanh, đóng gói kín đáo.",
      daysAgo: 26,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 15,
      rating: 4,
      title: "Nâng rất tốt, nên dán hơi chếch để gom khe đẹp hơn",
      body: "Làm theo hướng dẫn của shop dán chếch 45 độ rồi cài móc là đẹp xuất sắc. Rất đáng mua!",
      daysAgo: 38,
      helpfulVotes: 2,
    },
  ],
  "combo-2-ao-dan-don-3cm": [
    {
      reviewerIndex: 3,
      rating: 5,
      title: "Combo 2 cái quá hời, lên form siêu đẹp",
      body: "Mình mua 1 bộ đi chụp kỷ yếu với đi tiệc cưới, độn 3cm mà nhẹ bất ngờ, tạo khe rõ lắm nha.",
      daysAgo: 6,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 8,
      rating: 5,
      title: "Bám chắc, dùng thay phiên rất bền",
      body: "Mua combo vừa rẻ hơn vừa có sẵn cặp dự phòng mang đi du lịch. Keo êm không bị đỏ da.",
      daysAgo: 19,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 11,
      rating: 4,
      title: "Độn đẹp, hộp đựng gọn gàng",
      body: "Màu Da Cup A vừa vặn, mặc đầm body tôn dáng hẳn.",
      daysAgo: 31,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 17,
      rating: 5,
      title: "10 điểm cho độ bám và form dáng",
      body: "Giao Grab nhanh lắm, thử lên là ưng ngay từ lần đầu.",
      daysAgo: 42,
      helpfulVotes: 2,
    },
  ],
  "ao-dan-xoai-su-don-2-cm": [
    {
      reviewerIndex: 4,
      rating: 5,
      title: "Áo xoài su mịn mát, độn 2cm vừa chuẩn",
      body: "Bề mặt vải su mịn cực kỳ dễ chịu, không bị rít vào váy áo bên ngoài. Độn 2cm nâng gom tự nhiên lắm.",
      daysAgo: 5,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 7,
      rating: 5,
      title: "Màu Đen mặc đầm đen tiệc tối siêu sang",
      body: "Mình lấy màu Đen Cup B, dán chắc chắn, không sợ bị lộ màu sáng khi mặc đầm đen cổ sâu.",
      daysAgo: 16,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 12,
      rating: 4,
      title: "Nhẹ hơn silicone nguyên khối, dễ mặc",
      body: "Dáng xoài ôm sát bầu ngực, đeo lâu không bị nặng vai hay bí bách.",
      daysAgo: 28,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 16,
      rating: 5,
      title: "Rất hài lòng, sẽ mua thêm màu Da",
      body: "Keo chắc, form đẹp, đóng gói cẩn thận che tên sản phẩm.",
      daysAgo: 40,
      helpfulVotes: 1,
    },
  ],
  "ao-dan-tron-su-don-2cm": [
    {
      reviewerIndex: 5,
      rating: 5,
      title: "Dáng tròn su nhẹ tênh, mặc áo thun rất đẹp",
      body: "Mình mua 2 cặp màu Da Cup A. Mặt su mịn nên mặc áo body không bị lộ đường viền, độn 2cm vừa vặn tự nhiên.",
      daysAgo: 4,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 9,
      rating: 5,
      title: "Bám chắc cả ngày, không bị bí",
      body: "Nhẹ hơn mình nghĩ nhiều, dán đi làm từ sáng đến chiều vẫn bám tốt và cực kỳ thoải mái.",
      daysAgo: 15,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 13,
      rating: 4,
      title: "Lên form tròn đẹp, dễ vệ sinh",
      body: "Chất vải su mềm mịn, mặc áo hai dây hay đầm ống đều hợp.",
      daysAgo: 27,
      helpfulVotes: 1,
    },
    {
      reviewerIndex: 15,
      rating: 5,
      title: "Giao hàng siêu nhanh, đúng size",
      body: "Tư vấn chọn cup chuẩn, dán lên ôm khít không bị hở mép.",
      daysAgo: 39,
      helpfulVotes: 2,
    },
  ],
  "ao-dan-tron-su-don-5cm": [
    {
      reviewerIndex: 6,
      rating: 5,
      title: "Độn 5cm siêu đẩy nhưng vẫn cực kỳ nhẹ",
      body: "Bất ngờ vì dày 5cm mà áo su nhẹ tênh chứ không bị nặng trĩu như áo silicone. Lên dáng đầy đặn bất ngờ cho nàng ngực nhỏ!",
      daysAgo: 3,
      helpfulVotes: 6,
    },
    {
      reviewerIndex: 10,
      rating: 5,
      title: "Chân ái mặc váy cưới và đầm dạ hội",
      body: "Mình mua 2 cặp Da & Đen để đi tiệc. Đẩy form siêu đẹp, keo bám chắc nên nhảy múa thoải mái không lo xô lệch.",
      daysAgo: 13,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 14,
      rating: 5,
      title: "Tạo khe rõ, mềm mại không bị cứng",
      body: "Lớp mút su êm lắm, mặc cả tối không bị khó chịu. Rất đáng tiền nha các bạn.",
      daysAgo: 25,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 17,
      rating: 4,
      title: "Hack vòng 1 cực đỉnh",
      body: "Lên form cực kỳ tôn dáng khi mặc đầm cúp ngực. Nhớ lau sạch da trước khi dán là bám rất chắc.",
      daysAgo: 37,
      helpfulVotes: 2,
    },
  ],
  "mieng-dan-nhu-hoa-tron": [
    {
      reviewerIndex: 3,
      rating: 5,
      title: "Cơ bản nhưng chất lượng quá xịn",
      body: "Silicone mềm mịn, viền mỏng tiệp da hoàn toàn. Mình dùng hằng ngày thay áo lót gọng cực kỳ thoải mái.",
      daysAgo: 5,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 7,
      rating: 5,
      title: "Bám chắc, không bị hằn dưới áo mỏng",
      body: "Mặc áo thun ôm hay đầm lụa đều mịn phẳng tự nhiên. Combo 3 cặp giá quá tốt.",
      daysAgo: 16,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 11,
      rating: 4,
      title: "Êm da, dễ rửa và bảo quản",
      body: "Tháo ra không bị đau rát, giữ lại miếng nilon dán lại sau khi rửa là dùng được rất nhiều lần.",
      daysAgo: 28,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 16,
      rating: 5,
      title: "Giao nhanh, gói hàng kín đáo",
      body: "Rất ưng cách đóng gói tinh tế của Auria, sản phẩm dùng thích sẽ ủng hộ dài dài.",
      daysAgo: 41,
      helpfulVotes: 1,
    },
  ],
  "mieng-dan-nhu-hoa-thong-hoi-loc-xoay": [
    {
      reviewerIndex: 4,
      rating: 5,
      title: "Lỗ thông hơi lốc xoáy cực thoáng mát",
      body: "Thiết kế rãnh thông hơi rất thông minh, mặc cả ngày trời nắng nóng không hề bị hầm bí hay ngứa rát.",
      daysAgo: 2,
      helpfulVotes: 5,
    },
    {
      reviewerIndex: 8,
      rating: 5,
      title: "Bám chắc kể cả khi ra mồ hôi",
      body: "Mình mặc đi tập yoga và đi dạo phố cả buổi mà miếng dán vẫn bám chắc nguyên vẹn, không bị trượt.",
      daysAgo: 11,
      helpfulVotes: 4,
    },
    {
      reviewerIndex: 12,
      rating: 5,
      title: "Viền mỏng đẹp, combo 3 cặp siêu tiết kiệm",
      body: "Chất silicone mịn đẹp hơn hẳn mấy loại mua ngoài chợ, đáng từng đồng. Đã mua combo 3 cặp dùng dần.",
      daysAgo: 22,
      helpfulVotes: 3,
    },
    {
      reviewerIndex: 14,
      rating: 4,
      title: "Mềm nhẹ, dễ chịu trên da",
      body: "Màu tiệp da tự nhiên, che phủ tốt. Giao Grab trong ngày siêu tiện.",
      daysAgo: 34,
      helpfulVotes: 2,
    },
    {
      reviewerIndex: 17,
      rating: 5,
      title: "Rất ưng, sẽ mua tặng thêm cho chị gái",
      body: "Đóng gói sạch sẽ lịch sự, dán êm và thoáng khí thật sự.",
      daysAgo: 46,
      helpfulVotes: 1,
    },
  ],
};

async function main() {
  // 1. Upsert reviewer users
  const userIds: string[] = [];
  for (const reviewer of REVIEWERS) {
    const user = await prisma.user.upsert({
      where: { email: reviewer.email },
      update: { name: reviewer.name },
      create: {
        email: reviewer.email,
        name: reviewer.name,
      },
      select: { id: true },
    });
    userIds.push(user.id);
  }

  // 2. Load active products by slug
  const products = await prisma.product.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, slug: true, name: true },
  });
  const productBySlug = new Map(products.map((p) => [p.slug, p]));

  const now = Date.now();
  let createdOrUpdated = 0;
  let helpfulCreated = 0;

  for (const [slug, items] of Object.entries(REVIEWS_BY_SLUG)) {
    const product = productBySlug.get(slug);
    if (!product) {
      console.warn(`Skipping unknown/inactive slug: ${slug}`);
      continue;
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const userId = userIds[item.reviewerIndex];
      const createdAt = new Date(now - item.daysAgo * 24 * 60 * 60 * 1000 - i * 37 * 60 * 1000);

      const review = await prisma.productReview.upsert({
        where: {
          productId_userId: {
            productId: product.id,
            userId,
          },
        },
        update: {
          rating: item.rating,
          title: item.title,
          body: item.body,
          isVerifiedPurchase: item.verified ?? true,
          status: "APPROVED",
        },
        create: {
          productId: product.id,
          userId,
          rating: item.rating,
          title: item.title,
          body: item.body,
          isVerifiedPurchase: item.verified ?? true,
          status: "APPROVED",
          createdAt,
          updatedAt: createdAt,
        },
        select: { id: true },
      });
      createdOrUpdated++;

      const targetVotes = item.helpfulVotes ?? 0;
      for (let v = 0; v < targetVotes; v++) {
        const voterIndex = (item.reviewerIndex + v + 1) % userIds.length;
        const voterId = userIds[voterIndex];
        await prisma.reviewHelpfulVote.upsert({
          where: {
            reviewId_userId: {
              reviewId: review.id,
              userId: voterId,
            },
          },
          update: {},
          create: {
            reviewId: review.id,
            userId: voterId,
          },
        });
        helpfulCreated++;
      }
    }
  }

  console.log(`Seeded ${createdOrUpdated} reviews and ${helpfulCreated} helpful votes across ${Object.keys(REVIEWS_BY_SLUG).length} products.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
