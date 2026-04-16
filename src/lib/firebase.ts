import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// In AI Studio, these are often injected or provided in a config file.
// If firebase-applet-config.json exists, we'd use it.
// For now, we'll use a placeholder structure that the user can fill or the system will inject.
const firebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY || "placeholder",
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || "placeholder",
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || "placeholder",
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || "placeholder",
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "placeholder",
  appId: process.env.VITE_FIREBASE_APP_ID || "placeholder"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
