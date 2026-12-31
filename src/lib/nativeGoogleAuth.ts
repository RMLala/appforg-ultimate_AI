import { SocialLogin, type GoogleLoginResponseOnline } from '@capgo/capacitor-social-login';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase';

let socialLoginInitPromise: Promise<void> | null = null;

function getWebClientId(): string {
  const id = String((firebaseConfig as { oAuthClientId?: string }).oAuthClientId || '').trim();
  if (!id) {
    throw new Error('Identifiant OAuth Web Firebase manquant (oAuthClientId).');
  }
  return id;
}

export async function ensureNativeGoogleInitialized(): Promise<void> {
  if (!socialLoginInitPromise) {
    socialLoginInitPromise = SocialLogin.initialize({
      google: {
        webClientId: getWebClientId(),
        mode: 'online',
      },
    }).catch((err) => {
      socialLoginInitPromise = null;
      throw err;
    });
  }
  return socialLoginInitPromise;
}

/**
 * Signs in natively via Android Credential Manager (no WebView popup) and links the
 * returned Google ID token directly to Firebase Authentication.
 */
export async function nativeGoogleSignInForFirebase(): Promise<{ email: string }> {
  await ensureNativeGoogleInitialized();
  const res = await SocialLogin.login({
    provider: 'google',
    options: {
      style: 'standard',
    },
  });
  const result = res.result as GoogleLoginResponseOnline;
  const idToken = result?.idToken;
  if (!idToken) {
    throw new Error('Google n’a pas retourné de jeton d’identité (idToken).');
  }
  const credential = GoogleAuthProvider.credential(idToken);
  const signed = await signInWithCredential(auth, credential);
  return { email: signed.user.email || result?.profile?.email || '' };
}

/**
 * Signs in natively on Android and requests the Google Drive OAuth access token via
 * Google Play Services AuthorizationClient (kept strictly in JS memory by caller).
 */
export async function nativeGoogleSignInForDrive(
  scope: string
): Promise<{ accessToken: string; email: string }> {
  await ensureNativeGoogleInitialized();
  const res = await SocialLogin.login({
    provider: 'google',
    options: {
      style: 'standard',
      scopes: [scope],
    },
  });
  const result = res.result as GoogleLoginResponseOnline;
  const accessToken = result?.accessToken?.token || '';
  if (!accessToken) {
    throw new Error(
      'Google Play Services n’a pas retourné de jeton d’accès Google Drive. Vérifiez votre autorisation puis réessayez.'
    );
  }
  let email = result?.profile?.email || '';
  if (result?.idToken && !auth.currentUser) {
    try {
      const signed = await signInWithCredential(auth, GoogleAuthProvider.credential(result.idToken));
      email = signed.user.email || email;
    } catch {
      // Keep Drive token usable even if Firebase link is skipped/retried
    }
  }
  return { accessToken, email };
}

export async function nativeGoogleSignOut(): Promise<void> {
  try {
    await ensureNativeGoogleInitialized();
    await SocialLogin.logout({ provider: 'google' });
  } catch {
    // Non-fatal if user was never signed in via native provider
  }
}
