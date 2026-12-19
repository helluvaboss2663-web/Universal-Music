import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { isTauriDesktop } from './tauriBridge';

export const PRIMARY_ADMIN_EMAIL = 'helluvaboss2663@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuthState(
  cb: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(auth, cb);
}

const desktopMode = isTauriDesktop();
if (desktopMode) {
  void setPersistence(auth, browserLocalPersistence).catch(() => {
    // Ignore persistence fallback errors
  });
}

let redirectResultPromise: Promise<User | null> | null = null;
export function consumeGoogleRedirectResult(): Promise<User | null> {
  if (!desktopMode) return Promise.resolve(null);
  if (!redirectResultPromise) {
    redirectResultPromise = getRedirectResult(auth).then((cred) => cred?.user ?? null);
  }
  return redirectResultPromise;
}

export async function signInWithGoogle(): Promise<User | null> {
  if (desktopMode) {
    await setPersistence(auth, browserLocalPersistence).catch(() => {
      // Continue with default persistence if browserLocalPersistence unavailable
    });
    await signInWithRedirect(auth, googleProvider);
    return null;
  }
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export function isPrimaryAdminEmail(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
}

export async function syncAndCheckAdminProfile(
  user: User,
): Promise<{ isAdmin: boolean; adminModeEnabled: boolean }> {
  if (!user.emailVerified) {
    return { isAdmin: false, adminModeEnabled: false };
  }

  let hasAdminGrant = isPrimaryAdminEmail(user);
  if (!hasAdminGrant) {
    const adminPath = `admins/${user.uid}`;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      hasAdminGrant = adminSnap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, adminPath);
    }
  }

  const userPath = `users/${user.uid}`;
  let adminModeEnabled = false;
  const safeEmail = (user.email || '').slice(0, 254);
  const safeDisplayName = (
    user.displayName ||
    safeEmail.split('@')[0] ||
    'User'
  ).slice(0, 120);
  const safePhoto = (user.photoURL || '').slice(0, 512);

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: safeEmail,
        displayName: safeDisplayName,
        photoURL: safePhoto,
        adminModeEnabled: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      adminModeEnabled = false;
    } else {
      const data = snap.data() as {
        adminModeEnabled?: boolean;
        displayName?: string;
        email?: string;
        photoURL?: string;
      };
      adminModeEnabled = hasAdminGrant && Boolean(data.adminModeEnabled);
      if (
        data.displayName !== safeDisplayName ||
        data.email !== safeEmail ||
        (data.photoURL || '') !== safePhoto
      ) {
        await updateDoc(userRef, {
          displayName: safeDisplayName,
          email: safeEmail,
          photoURL: safePhoto,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  return { isAdmin: hasAdminGrant, adminModeEnabled };
}

export async function saveAdminModePreference(
  uid: string,
  enabled: boolean,
): Promise<void> {
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      adminModeEnabled: enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}
