/* Dữ liệu khởi tạo. Xoá server/data/saigontrade.json để nạp lại từ đây.
   Không có sự kiện mẫu: sự kiện thêm qua form "Thêm buổi đi sự kiện" hoặc thư mục photo/. */

export const SEED = {
  settings: {
    /* Danh sách sảnh tại SECC hiện trong ô chọn "Sảnh". Sửa cho đúng sơ đồ thực tế. */
    halls: [
      "Hall A1",
      "Hall A2",
      "Hall A3",
      "Hall A4",
      "Hall B1",
      "Hall B2",
      "Hall B3",
      "Hội trường",
      "Khu ngoài trời",
    ],
    /* Gợi ý phòng ban (người dùng vẫn gõ được tên khác) */
    departments: [
      "Ban Giám đốc",
      "Kinh doanh",
      "Marketing",
      "Xuất nhập khẩu",
      "Chăm sóc khách hàng",
      "Hành chính – Nhân sự",
      "Kế toán",
      "Vận hành – Kho",
    ],
  },

  events: [],

  /* { id, event, src, thumb, w, h, name, dept, caption, created } — thêm qua form "Tải ảnh lên" */
  photos: [],
};
