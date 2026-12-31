import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const BOOTSTRAP_ADMIN_EMAIL = 'lalainaadclick@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIREBASE_CONSOLE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data`;

/** Converts Firebase Auth errors into clear, actionable French messages. */
export function formatFirebaseAuthError(err: unknown): string {
  const code = String((err as { code?: string })?.code || '');
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  const combined = `${code} ${rawMsg}`.toLowerCase();

  if (combined.includes('popup-closed-by-user') || combined.includes('cancelled-popup-request')) {
    return 'Fenêtre de connexion Google fermée avant la fin.';
  }
  if (combined.includes('popup-blocked')) {
    return 'La fenêtre Google a été bloquée par le navigateur. Autorisez les pop-ups puis réessayez.';
  }
  if (combined.includes('unauthorized-domain')) {
    return 'Ce domaine n’est pas encore autorisé dans Firebase Authentication (Domaines autorisés).';
  }
  if (combined.includes('operation-not-allowed')) {
    return 'La connexion Google n’est pas encore activée dans Firebase Authentication.';
  }
  if (combined.includes('requested action is invalid') || combined.includes('invalid-action') || combined.includes('web-storage-unsupported')) {
    return 'La connexion Google par pop-up Firebase n’est pas prise en charge dans cet environnement (APK Android / WebView). Utilisez l’application depuis un navigateur web ou le mode local.';
  }
  if (
    combined.includes('developer_error') ||
    combined.includes('apiexception: 10') ||
    combined.includes('error 10') ||
    combined.includes('sha-1')
  ) {
    return 'Configuration Android Google incomplète (code 10). Vérifiez le package com.appforge.studiobusiness et l’empreinte SHA-1 dans Firebase Console.';
  }
  if (
    combined.includes('cancel') ||
    combined.includes('canceled') ||
    combined.includes('cancelled') ||
    combined.includes('user dismissed')
  ) {
    return 'Connexion Google annulée.';
  }
  if (combined.includes('no credential') || combined.includes('no accounts')) {
    return 'Aucun compte Google disponible sur cet appareil. Ajoutez un compte Google dans les paramètres Android.';
  }
  if (combined.includes('network-request-failed')) {
    return 'Erreur réseau pendant la connexion Google. Vérifiez votre connexion Internet.';
  }
  return rawMsg || 'Échec de la connexion Google Firebase.';
}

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

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
