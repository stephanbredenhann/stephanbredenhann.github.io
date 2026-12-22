import { randomBytes } from 'node:crypto';
const secret = [...randomBytes(32)].map((b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[b & 31]).join('');
console.log(`Put this in .env (or deploy/.env):\n\n  ADMIN_TOTP_SECRET=${secret}\n\nThen add it to your authenticator app by typing the key, or by turning this into a QR code\n(your own /qr-maker/ in text mode works and never leaves the browser):\n\n  otpauth://totp/stephanbredenhann.dev?secret=${secret}&issuer=stephanbredenhann.dev\n`);
