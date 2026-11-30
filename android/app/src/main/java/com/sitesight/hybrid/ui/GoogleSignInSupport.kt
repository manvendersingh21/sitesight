package com.sitesight.hybrid.ui

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException

sealed interface GoogleIdTokenResult {
    data class Token(val idToken: String) : GoogleIdTokenResult
    data object Cancelled : GoogleIdTokenResult
    data class Failed(val message: String) : GoogleIdTokenResult
}

object GoogleSignInSupport {
    const val NOT_ENABLED_MESSAGE = "Google sign-in isn't enabled for this build yet."

    /**
     * The google-services plugin only generates default_web_client_id when google-services.json carries an
     * OAuth web client, so it is resolved by name at runtime instead of through R.string.
     */
    fun webClientId(context: Context): String? {
        val resId = context.resources.getIdentifier("default_web_client_id", "string", context.packageName)
        if (resId == 0) return null
        return context.getString(resId).trim().takeIf { it.isNotEmpty() }
    }

    suspend fun requestIdToken(activityContext: Context, webClientId: String): GoogleIdTokenResult {
        val option = GetSignInWithGoogleOption.Builder(webClientId).build()
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(option)
            .build()
        return try {
            val credential = CredentialManager.create(activityContext)
                .getCredential(activityContext, request)
                .credential
            if (credential is CustomCredential &&
                credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
            ) {
                GoogleIdTokenResult.Token(GoogleIdTokenCredential.createFrom(credential.data).idToken)
            } else {
                GoogleIdTokenResult.Failed("Google returned an unexpected credential type.")
            }
        } catch (e: GetCredentialCancellationException) {
            GoogleIdTokenResult.Cancelled
        } catch (e: NoCredentialException) {
            GoogleIdTokenResult.Failed("No Google account is available on this device.")
        } catch (e: GetCredentialException) {
            GoogleIdTokenResult.Failed("Google sign-in failed: ${e.message ?: e.type}")
        } catch (e: GoogleIdTokenParsingException) {
            GoogleIdTokenResult.Failed("Google sign-in returned an unreadable token.")
        }
    }
}
