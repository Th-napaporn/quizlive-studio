# 🚀 คู่มือ Deploy QuizLive Studio ขึ้น GitHub Pages + Firebase (ฟรี 100% ไม่ต้องมีเซิร์ฟเวอร์)

ชุดไฟล์สำหรับรันบน **GitHub Pages** ถูกเตรียมไว้ครบแล้วในโฟลเดอร์ `docs/` พร้อมกฎความปลอดภัยใน `firestore.rules` และ `storage.rules` ทำตาม 4 ขั้นตอนด้านล่างนี้ภายใน ~10 นาทีครับ

---

## ขั้นตอนที่ 1: สร้างโปรเจกต์ Firebase (ฟรี Spark Plan)

1. เข้าไปที่ [Firebase Console](https://console.firebase.google.com/) แล้วล็อกอินด้วยบัญชี Google
2. กด **Create a project** (สร้างโปรเจกต์) → ตั้งชื่อ เช่น `quizlive-studio` → ปิด Google Analytics (ไม่จำเป็น) → กด **Create project**

---

## ขั้นตอนที่ 2: เปิดใช้งาน Authentication และ Firestore Database

### 2.1 เปิดใช้งาน Authentication (ระบบ Login)
1. เมนูซ้ายเลือก **Build → Authentication** → กด **Get started**
2. แท็บ **Sign-in method** ให้กดเปิดใช้งาน **3 ตัวนี้**:
   * **Email/Password** → เปิด **Enable** → Save *(สำหรับผู้สอนสมัคร/ล็อกอินด้วยอีเมล)*
   * **Google** → เปิด **Enable** → ใส่อีเมล Support → Save *(สำหรับผู้สอนล็อกอินด้วย Google 1 คลิก)*
   * **Anonymous** → เปิด **Enable** → Save *(**จำเป็นมาก!** เพื่อให้ผู้เรียนเข้าเล่นด้วย PIN ได้ทันทีโดยไม่ต้องสมัครสมาชิก)*
3. ไปที่แท็บ **Settings → Authorized domains** → กด **Add domain** แล้วเพิ่ม:
   * `<ชื่อ-github-username>.github.io` *(ใส่เฉพาะโดเมน **ห้ามใส่** `https://` หรือชื่อ repo)*

### 2.2 สร้าง Cloud Firestore Database
1. เมนูซ้ายเลือก **Build → Firestore Database** → กด **Create database**
2. เลือก Location ใกล้ไทย เช่น **`asia-southeast1` (Singapore)**
3. เลือกโหมด **Start in production mode** → กด **Create**
4. เมื่อสร้างเสร็จ ให้กดแท็บ **Rules** → ลบของเดิมออกทั้งหมด → **คัดลอกโค้ดทั้งหมดจากไฟล์ `firestore.rules`** ในโฟลเดอร์โปรเจกต์ไปวางแทน → กด **Publish**

### 2.3 (ไม่บังคับ) เปิด Firebase Storage สำหรับอัปโหลดคลิปวิดีโอ
* **ถ้าใช้ฟรี 100% (Spark Plan ไม่ผูกบัตรเครดิต):** ไม่ต้องเปิด Storage ก็ได้ครับ! ระบบจะเก็บรูปภาพและหน้าสไลด์ PDF ลงใน Firestore ให้อัตโนมัติ (ส่วนวิดีโอให้ใช้ปุ่ม `🔗 วางลิงก์สื่อ` แทน)
* **ถ้าต้องการอัปโหลดไฟล์วิดีโอตรงเข้า Firebase:** เปิด **Build → Storage** → คัดลอกกฎจาก `storage.rules` ไปวางในแท็บ Rules → Publish และเปลี่ยน `window.FIREBASE_USE_STORAGE = true;` ใน `docs/js/firebase-config.js`

---

## ขั้นตอนที่ 3: คัดลอก `firebaseConfig` มาใส่ในโปรเจกต์

1. ใน Firebase Console กดไอคอนรูปฟันเฟืองข้าง Project Overview → **Project settings**
2. เลื่อนลงมาที่ **Your apps** → กดไอคอนเว็บ **`</>`**
3. ตั้งชื่อ App nickname (เช่น `QuizLive Web`) → **ไม่ต้องติ๊ก** Firebase Hosting → กด **Register app**
4. คัดลอกค่าภายใน `firebaseConfig = { ... }` มาแทนที่ในไฟล์ **`docs/js/firebase-config.js`**:
   ```js
   window.FIREBASE_CONFIG = {
     apiKey: "AIzaSy...",
     authDomain: "quizlive-studio.firebaseapp.com",
     projectId: "quizlive-studio",
     storageBucket: "quizlive-studio.firebasestorage.app",
     messagingSenderId: "1234567890",
     appId: "1:1234567890:web:abcdef...",
   };
   ```
5. บันทึกไฟล์ `docs/js/firebase-config.js`

---

## ขั้นตอนที่ 4: Push ขึ้น GitHub และเปิด GitHub Pages

1. สร้าง Repository ใหม่บน [GitHub](https://github.com/new) เช่นชื่อ `quizlive-studio` (เลือก Public)
2. เปิด Terminal บน Mac แล้วรันคำสั่ง:
   ```bash
   cd /Users/test/Desktop/Game
   git init
   git add .
   git commit -m "Deploy QuizLive Studio (GitHub Pages + Firebase)"
   git branch -M main
   git remote add origin https://github.com/<ชื่อ-github-ของคุณ>/quizlive-studio.git
   git push -u origin main
   ```
3. บนหน้า GitHub Repository ไปที่ **Settings → Pages**
4. ในหัวข้อ **Build and deployment**:
   * **Source:** `Deploy from a branch`
   * **Branch:** เลือก **`main`** และโฟลเดอร์เลือก **`/docs`** → กด **Save**
5. รอประมาณ 1–2 นาที GitHub จะแสดงลิงก์เว็บจริงของคุณ เช่น:
   ```
   https://<ชื่อ-github-ของคุณ>.github.io/quizlive-studio/
   ```

🎉 **เสร็จสมบูรณ์!** ตอนนี้คุณสามารถเปิดลิงก์เว็บนี้จากคอมพิวเตอร์หรือมือถือที่ไหนก็ได้ในโลก สร้างควิซ, นำเข้าหน้าสไลด์ PDF, สร้างห้อง PIN + QR Code ให้นักเรียนสแกนเล่นสดพร้อมกัน และส่งออกรายงาน PDF / Excel ได้ตลอด 24 ชม. ฟรี 100% ครับ!
