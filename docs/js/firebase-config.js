/**
 * =========================================================================
 * การตั้งค่า Firebase สำหรับ QuizLive Studio (GitHub Pages Edition)
 * =========================================================================
 * วิธีรับค่า firebaseConfig:
 * 1. ไปที่ https://console.firebase.google.com/ -> เลือกโปรเจกต์ของคุณ
 * 2. กดปุ่มรูปฟันเฟือง (Project Settings) -> เลื่อนลงมาที่ "Your apps"
 * 3. กดไอคอน Web (</>) -> ตั้งชื่อแอป -> กด Register app
 * 4. คัดลอกค่า apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId
 *    มาแทนที่ด้านล่างนี้ แล้ว Commit & Push ขึ้น GitHub ได้เลยครับ!
 */
window.FIREBASE_CONFIG = {
apiKey: "AIzaSyAAIC9wn2z_g87VfSl-3hBgZfyYNE4emdA",
  authDomain: "quizlive-studio.firebaseapp.com",
  projectId: "quizlive-studio",
  storageBucket: "quizlive-studio.firebasestorage.app",
  messagingSenderId: "243629937464",
  appId: "1:243629937464:web:3b459741551ceb676627cd"
};

/**
 * หากเปิดใช้งาน Firebase Storage (ต้องผูก Blaze Plan สำหรับโปรเจกต์ใหม่บางบัญชี)
 * ให้ตั้งเป็น true เพื่อให้รองรับการอัปโหลดคลิปวิดีโอขนาดใหญ่
 * หากใช้ฟรี 100% (Spark Plan โดยไม่เปิด Storage) ตั้งเป็น false ระบบจะเก็บรูปภาพและหน้า PDF
 * ลงใน Firestore อัตโนมัติ (ฟรี ไม่ต้องผูกบัตรเครดิต!)
 */
window.FIREBASE_USE_STORAGE = false;
