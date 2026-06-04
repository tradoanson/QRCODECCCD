# PWA quet QR CCCD luu Google Sheet

Thu muc nay gom day du ma nguon:

- `index.html`
- `style.css`
- `app.js`
- `manifest.json`
- `service-worker.js`
- `jsQR.js`
- `officers.js`
- `logo.png`
- `Code.gs`

## Cach cai dat nhanh

1. Tao Google Sheet moi.
2. Vao `Extensions` > `Apps Script`.
3. Dan noi dung `Code.gs` vao Apps Script va luu.
4. Chon `Deploy` > `New deployment` > `Web app`.
5. `Execute as`: chon `Me`.
6. `Who has access`: chon `Anyone`.
7. Deploy, cap quyen va copy URL Web App ket thuc bang `/exec`.
8. Mo `app.js`, thay:

```javascript
const GOOGLE_SCRIPT_URL = "THAY_BANG_URL_APPS_SCRIPT";
```

Bang URL Apps Script vua copy.

9. Dua cac file frontend len Vercel:

- `index.html`
- `style.css`
- `app.js`
- `manifest.json`
- `service-worker.js`
- `jsQR.js`
- `officers.js`
- `logo.png`

10. Mo link Vercel HTTPS tren dien thoai de quet QR CCCD.

## Cach su dung

1. Bam `Bat dau quet`.
2. Cap quyen camera.
3. Quet QR CCCD.
4. Kiem tra va sua thong tin neu can.
5. Chon `Cong chinh` hoac `Cong phu`.
6. Nhap noi dung lien he va so dien thoai neu co.
7. Bam `Luu Google Sheet`.
8. Bam `Quet tiep` cho nguoi tiep theo.

Neu khong quet duoc, bam `Nhap tay`, dien thong tin roi luu.

## Luu y

- Camera can HTTPS, nen hay dung link Vercel.
- Khong luu tu dong sau khi quet; nguoi dung phai bam luu.
- Apps Script se tu tao sheet `NHAN_KHAU` va dong tieu de neu chua co.
- Apps Script se tu tao sheet `TONG_CA_NGAY` de tong hop luot vao theo ngay, cong va ca truc.
- Neu trung so CCCD, Apps Script se tra ve thong bao `Da ton tai CCCD`.
- Khi thay doi `Code.gs`, can deploy lai Google Apps Script de Web App nhan ban moi.
