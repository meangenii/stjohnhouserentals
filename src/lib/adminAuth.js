import {
  GoogleAuthProvider,
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth'
import { getFirebaseApp, isFirebaseConfigured } from './firebase'

const authEmulatorHost = String(import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST ?? '').trim()

const adminAllowedEmails = String(import.meta.env.VITE_ADMIN_EMAILS ?? '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean)

let authInstance = null
let authEmulatorConnected = false

export function isAdminEmail(email) {
  if (!adminAllowedEmails.length) {
    return false
  }

  return adminAllowedEmails.includes(String(email ?? '').toLowerCase())
}

export function getAdminAuth() {
  if (!isFirebaseConfigured()) {
    return null
  }

  if (!authInstance) {
    authInstance = getAuth(getFirebaseApp())

    if (authEmulatorHost && !authEmulatorConnected) {
      connectAuthEmulator(authInstance, `http://${authEmulatorHost}`, { disableWarnings: true })
      authEmulatorConnected = true
    }
  }

  return authInstance
}

export function observeAdminUser(callback) {
  const auth = getAdminAuth()

  if (!auth) {
    callback(null)
    return () => {}
  }

  // signInAdminWithGoogle() rejects a non-allowed email at sign-in time, but that
  // check never runs again here - a Google account signed in some other way (e.g.
  // directly through the Firebase SDK from devtools) would otherwise read as an
  // authenticated admin to every consumer of this callback.
  return onAuthStateChanged(auth, (user) => {
    callback(user && isAdminEmail(user.email) ? user : null)
  })
}

export async function signInAdminWithGoogle() {
  const auth = getAdminAuth()

  if (!auth) {
    throw new Error('Firebase is not configured.')
  }

  await setPersistence(auth, browserLocalPersistence)
  const provider = new GoogleAuthProvider()
  const result = await signInWithPopup(auth, provider)

  if (!isAdminEmail(result.user.email)) {
    await signOut(auth)
    throw new Error(`${result.user.email} is not authorized to access this admin area.`)
  }

  return result
}

export async function signOutAdmin() {
  const auth = getAdminAuth()

  if (!auth) {
    return
  }

  await signOut(auth)
}

export async function getAdminIdToken(forceRefresh = false) {
  const auth = getAdminAuth()
  const user = auth?.currentUser

  if (!user) {
    return ''
  }

  return user.getIdToken(forceRefresh)
}

export async function waitForAdminIdToken({ forceRefresh = false, timeoutMs = 5000 } = {}) {
  const auth = getAdminAuth()

  if (!auth) {
    return ''
  }

  if (auth.currentUser && isAdminEmail(auth.currentUser.email)) {
    return auth.currentUser.getIdToken(forceRefresh)
  }

  return new Promise((resolve) => {
    let settled = false
    let unsubscribe = () => {}
    const timeoutId = window.setTimeout(() => {
      if (settled) {
        return
      }

      settled = true
      unsubscribe()
      resolve('')
    }, timeoutMs)

    unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (settled) {
        return
      }

      if (!user) {
        settled = true
        window.clearTimeout(timeoutId)
        unsubscribe()
        resolve('')
        return
      }

      if (!isAdminEmail(user.email)) {
        settled = true
        window.clearTimeout(timeoutId)
        unsubscribe()
        resolve('')
        return
      }

      settled = true
      window.clearTimeout(timeoutId)
      unsubscribe()
      resolve(await user.getIdToken(forceRefresh))
    })
  })
}
