// firebase.js
// Put your Firebase config here. This file must be loaded before script.js in every page.
// Uses Firebase compat build (the pages below expect firebase.* globals).

const firebaseConfig = {
    apiKey: "AIzaSyBMoTp7noogsHSyjHEIWDjFrzLUo5AoCIU",
    authDomain: "bidguard.firebaseapp.com",
    projectId: "bidguard",
    storageBucket: "bidguard.firebasestorage.app",
    messagingSenderId: "701465392148",
    appId: "1:701465392148:web:043008599c17551d20a301",
    measurementId: "G-KEQSKJS1B0"
  };
  
  // Initialize Firebase (compat)
  firebase.initializeApp(firebaseConfig);
  
  // Shortcuts used across script.js
  const auth = firebase.auth();
  const db = firebase.firestore();
  const storage = firebase.storage();
  