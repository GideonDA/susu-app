// ============================================================
//  STEP 1: Paste your Firebase config here
//  Get it from: Firebase Console → Project Settings → Your Apps
// ============================================================

import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyDbSmKH0Jk1T0kNd_r92pra0qbtQcF5BYA",
  authDomain: "susu-group-495c8.firebaseapp.com",
  projectId: "susu-group-495c8",
  storageBucket: "susu-group-495c8.firebasestorage.app",
  messagingSenderId: "165189490793",
  appId: "1:165189490793:web:242c8a42cca936b670eaf8"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const storage = getStorage(app);
