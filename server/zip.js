/* Ghi file .zip kiểu "store" (không nén: ảnh JPEG vốn đã nén) thẳng ra response, không cần thư viện ngoài.
   Giới hạn của định dạng zip thường: tổng dung lượng < 4 GB và < 65 535 tệp. */
import { readFileSync } from "node:fs";
import { once } from "node:events";

const CRC_T = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Ngày giờ kiểu MS-DOS từ chuỗi 'YYYY-MM-DD HH:mm:ss' */
function dosTime(s) {
  const m = String(s || "").match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)/);
  const [y, mo, d, h, mi, se] = m ? m.slice(1).map(Number) : [1980, 1, 1, 0, 0, 0];
  return {
    time: (h << 11) | (mi << 5) | (se >> 1),
    date: ((Math.max(y, 1980) - 1980) << 9) | (mo << 5) | d,
  };
}

/** entries: [{ name: 'thư-mục/tệp.jpg', path: đường dẫn trên đĩa | data: async () => Buffer, created }] → ghi zip vào res (stream).
   Đọc từng tệp và chờ gửi xong (drain) mới đọc tệp kế: album có video lớn không bị dồn hết vào bộ nhớ */
export async function sendZip(res, fname, entries) {
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
  const central = [];
  let offset = 0;
  for (const e of entries) {
    if (res.destroyed) return; /* người dùng huỷ tải */
    let data;
    try {
      data = e.data ? await e.data() : readFileSync(e.path);
    } catch {
      continue;
    } /* tệp đã mất / không tải được: bỏ qua */
    if (res.destroyed) return;
    const name = Buffer.from(e.name, "utf8"),
      crc = crc32(data),
      { time, date } = dosTime(e.created);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6); /* bit 11: tên tệp UTF-8 */
    head.writeUInt16LE(0, 8);
    head.writeUInt16LE(time, 10);
    head.writeUInt16LE(date, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(0, 28);
    res.write(head);
    res.write(name);
    if (!res.write(data))
      await Promise.race([once(res, "drain"), once(res, "close")]).catch(
        () => {},
      ); /* đóng giữa chừng: thoát vòng ở trên */
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42); /* các trường còn lại = 0 */
    central.push(cd, name);
    offset += 30 + name.length + data.length;
  }
  const cdBuf = Buffer.concat(central),
    end = Buffer.alloc(22),
    n = central.length / 2;
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(n, 8);
  end.writeUInt16LE(n, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  res.write(cdBuf);
  res.end(end);
}
