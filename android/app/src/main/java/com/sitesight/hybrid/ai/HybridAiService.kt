package com.sitesight.hybrid.ai

import android.graphics.Bitmap
import com.google.firebase.Firebase
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.APINotConfiguredException
import com.google.firebase.ai.type.FirebaseAIOnDeviceInvalidRequestException
import com.google.firebase.ai.type.FirebaseAIOnDeviceNotAvailableException
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.InvalidAPIKeyException
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.ServiceDisabledException
import com.google.firebase.ai.type.Content
import com.google.firebase.ai.type.content
import com.google.firebase.remoteconfig.remoteConfig
import com.sitesight.hybrid.SiteSightApp
import com.sitesight.hybrid.data.FirestoreRepository
import com.sitesight.hybrid.model.BillLineItem
import com.sitesight.hybrid.model.ClientFlowText
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.LineKinds
import com.sitesight.hybrid.model.EscalationDecision
import com.sitesight.hybrid.model.FieldNoteOutput
import com.sitesight.hybrid.model.HybridModeOption
import com.sitesight.hybrid.model.HybridRaceLegResult
import com.sitesight.hybrid.model.HybridRaceResult
import com.sitesight.hybrid.model.HybridResultMeta
import com.sitesight.hybrid.model.ManualAnalysisOutput
import com.sitesight.hybrid.model.QuoteItem
import com.sitesight.hybrid.model.QuoteTierOption
import com.sitesight.hybrid.model.RankedCrewMember
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.SiteSightJsonParser
import com.sitesight.hybrid.model.StreamingSafetyChunk
import com.sitesight.hybrid.model.TokenCount
import com.sitesight.hybrid.model.TokenUsage
import com.sitesight.hybrid.model.TriageOutput
import com.sitesight.hybrid.model.UrgencyLevel
import com.sitesight.hybrid.model.VisionDiagnosis
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import java.util.Locale

enum class HybridAiErrorKind {
    ON_DEVICE_UNAVAILABLE,
    OFFLINE_CLOUD_BLOCKED,
    FIREBASE_NOT_CONFIGURED,
    APP_CHECK_BLOCKED,
    MALFORMED_MODEL_RESPONSE,
    INFERENCE_FAILED,
}

data class TechHelpAnswer(val text: String, val source: String, val latencyMs: Long)

class HybridAiException(
    val kind: HybridAiErrorKind,
    val requestedMode: String,
    val attemptedModel: String,
    override val message: String,
    override val cause: Throwable? = null,
) : Exception(message, cause)

fun Throwable.isAppCheckRejection(): Boolean =
    generateSequence(this) { it.cause }.take(8).any { err ->
        val text = "${err::class.java.simpleName} ${err.message.orEmpty()}"
        text.contains("App Check", ignoreCase = true) ||
            text.contains("AppCheck", ignoreCase = true) ||
            text.contains("app_check", ignoreCase = true)
    }

class HybridAiService(
    private val repository: FirestoreRepository,
) {

    fun cloudFastModel(): String =
        runCatching { Firebase.remoteConfig.getString(SiteSightApp.RC_CLOUD_FAST_MODEL) }
            .getOrDefault("")
            .ifBlank { DEFAULT_CLOUD_FAST_MODEL }

    fun cloudVisionModel(): String =
        runCatching { Firebase.remoteConfig.getString(SiteSightApp.RC_CLOUD_VISION_MODEL) }
            .getOrDefault("")
            .ifBlank { DEFAULT_CLOUD_VISION_MODEL }

    fun complexPromptCharThreshold(): Int =
        runCatching {
            val raw = Firebase.remoteConfig.getLong(SiteSightApp.RC_COMPLEX_PROMPT_CHAR_THRESHOLD).toInt()
            if (raw > 0) raw else SiteSightJsonParser.DEFAULT_COMPLEX_PROMPT_CHAR_THRESHOLD
        }.getOrDefault(SiteSightJsonParser.DEFAULT_COMPLEX_PROMPT_CHAR_THRESHOLD)

    private fun shouldPrivacyScrub(): Boolean =
        runCatching { Firebase.remoteConfig.getBoolean(SiteSightApp.RC_PRIVACY_SCRUB_ON_DEVICE) }
            .getOrDefault(true)

    fun defaultModeFromRemoteConfig(): HybridModeOption =
        runCatching {
            HybridModeOption.fromWire(Firebase.remoteConfig.getString(SiteSightApp.RC_HYBRID_DEFAULT_MODE))
        }.getOrDefault(HybridModeOption.PREFER_ON_DEVICE)

    fun selectEscalationRoute(
        documentText: String,
        simulateDeadZone: Boolean,
        requestedMode: HybridModeOption? = null,
    ): EscalationDecision {
        return SiteSightJsonParser.selectEscalationRoute(
            documentText = documentText,
            thresholdChars = complexPromptCharThreshold(),
            isOffline = simulateDeadZone,
            requestedMode = requestedMode,
        )
    }

    @OptIn(PublicPreviewAPI::class)
    private fun effectiveInferenceMode(
        requested: HybridModeOption,
        simulateDeadZone: Boolean,
        attemptedModel: String,
    ): InferenceMode {
        if (simulateDeadZone && requested == HybridModeOption.ONLY_IN_CLOUD) {
            throw HybridAiException(
                kind = HybridAiErrorKind.OFFLINE_CLOUD_BLOCKED,
                requestedMode = requested.wireValue,
                attemptedModel = attemptedModel,
                message = "Dead-Zone Simulator is active: strict ONLY_IN_CLOUD inference ($attemptedModel) is blocked while offline.",
            )
        }
        return if (simulateDeadZone) InferenceMode.ONLY_ON_DEVICE else requested.inferenceMode
    }

    @OptIn(PublicPreviewAPI::class)
    suspend fun triageHomeProblem(
        description: String,
        mode: HybridModeOption,
        simulateDeadZone: Boolean,
        calledTrade: ServiceTrade? = null,
        earlierCallerTurns: List<String> = emptyList(),
        usageContractorId: String? = null,
    ): TriageOutput {
        val scrubbed = if (shouldPrivacyScrub()) {
            SiteSightJsonParser.scrubSensitiveInfo(description)
        } else {
            description
        }
        val cloudModel = cloudFastModel()
        val effectiveMode = effectiveInferenceMode(mode, simulateDeadZone, cloudModel)
        val startNs = System.nanoTime()

        val tradeContext = calledTrade?.let {
            "The caller phoned a ${it.displayLabel.lowercase()} contractor. Use service_type ${it.wireValue} unless the caller clearly describes a different trade."
        }.orEmpty()
        val history = earlierCallerTurns.map { it.trim() }.filter { it.isNotEmpty() }
            .joinToString(" / ") { SiteSightJsonParser.scrubSensitiveInfo(it) }
            .takeLast(1200)
        val historyLine = if (history.isNotEmpty()) "Earlier in the call the caller said: $history" else ""
        val prompt = """
            Classify this residential or light-commercial service issue.
            $tradeContext
            Return ONLY JSON with keys:
            {"service_type":"hvac"|"plumbing"|"electrical","urgency":"routine"|"urgent"|"emergency","summary":"one concise sentence about what the caller described","recommended_next_step":"short dispatch instruction"}
            $historyLine
            Latest caller words: ${scrubbed.take(1500)}
        """.trimIndent()

        return try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = cloudModel,
                onDeviceConfig = OnDeviceConfig(
                    mode = effectiveMode,
                    maxOutputTokens = 256,
                ),
            )
            val response = model.generateContent(prompt)
            val latencyMs = elapsedMsSince(startNs)
            val isOnDevice = response.inferenceSource == InferenceSource.ON_DEVICE
            val source = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD
            val modelLabel = if (isOnDevice) ON_DEVICE_MODEL_LABEL else cloudModel
            val usage = response.usageMetadata
            val meta = HybridResultMeta(
                source = source,
                model = modelLabel,
                latencyMs = latencyMs,
                promptTokens = usage?.promptTokenCount,
                outputTokens = usage?.candidatesTokenCount,
                totalTokens = usage?.totalTokenCount,
            )
            val parsed = SiteSightJsonParser.parseTriage(response.text.orEmpty(), meta)
                ?: throw HybridAiException(
                    kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                    requestedMode = effectiveMode.modeName(),
                    attemptedModel = modelLabel,
                    message = "Firebase AI Logic ($modelLabel) returned an unstructured triage output that did not match the expected JSON schema.",
                )

            logTelemetrySafe(
                source = source,
                task = "homeowner_triage",
                model = modelLabel,
                latencyMs = latencyMs,
                mode = mode.wireValue,
                totalTokens = usage?.totalTokenCount,
                usageContractorId = usageContractorId,
                promptChars = prompt.length,
                outputChars = response.text.orEmpty().length,
            )
            parsed.copy(scrubbedDescription = scrubbed)
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            throw mapToHybridAiException(t, effectiveMode, cloudModel, simulateDeadZone)
        }
    }

    @OptIn(PublicPreviewAPI::class)
    suspend fun scrubSensitiveNotes(
        rawText: String,
        mode: HybridModeOption,
        simulateDeadZone: Boolean,
        usageContractorId: String? = null,
    ): Pair<String, HybridResultMeta> {
        val startNs = System.nanoTime()
        // Deterministic pre-flight PII shield runs locally BEFORE any Firebase AI Logic call.
        val regexRedacted = SiteSightJsonParser.scrubSensitiveInfo(rawText)
        val cloudModel = cloudFastModel()
        val effectiveMode = effectiveInferenceMode(mode, simulateDeadZone, cloudModel)

        return try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = cloudModel,
                onDeviceConfig = OnDeviceConfig(mode = effectiveMode, maxOutputTokens = 320),
            )
            val prompt = """
                Verify all gate codes, alarm PINs, phone numbers, emails, SSNs, and credit cards are replaced with [REDACTED_*] tokens.
                Return ONLY the redacted text without adding new facts.
                Text: $regexRedacted
            """.trimIndent()
            val response = model.generateContent(prompt)
            val latencyMs = elapsedMsSince(startNs)
            val isOnDevice = response.inferenceSource == InferenceSource.ON_DEVICE
            val source = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD
            val modelLabel = if (isOnDevice) ON_DEVICE_MODEL_LABEL else cloudModel
            val modelText = response.text?.trim()?.takeIf { it.isNotEmpty() }
                ?: throw HybridAiException(
                    kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                    requestedMode = effectiveMode.modeName(),
                    attemptedModel = modelLabel,
                    message = "Firebase AI Logic ($modelLabel) returned an empty response during PII verification.",
                )
            val cleaned = SiteSightJsonParser.scrubSensitiveInfo(modelText)
            val usage = response.usageMetadata
            val meta = HybridResultMeta(
                source = source,
                model = modelLabel,
                latencyMs = latencyMs,
                promptTokens = usage?.promptTokenCount,
                outputTokens = usage?.candidatesTokenCount,
                totalTokens = usage?.totalTokenCount,
            )
            logTelemetrySafe(
                source = source,
                task = "privacy_scrub",
                model = modelLabel,
                latencyMs = latencyMs,
                mode = mode.wireValue,
                totalTokens = usage?.totalTokenCount,
                usageContractorId = usageContractorId,
                promptChars = prompt.length,
                outputChars = modelText.length,
            )
            cleaned to meta
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            throw mapToHybridAiException(t, effectiveMode, cloudModel, simulateDeadZone)
        }
    }

    @OptIn(PublicPreviewAPI::class)
    suspend fun structureDeadZoneFieldNote(
        rawDictation: String,
        mode: HybridModeOption,
        simulateDeadZone: Boolean,
        usageContractorId: String? = null,
    ): FieldNoteOutput {
        val redacted = SiteSightJsonParser.scrubSensitiveInfo(rawDictation)
        val cloudModel = cloudFastModel()
        val effectiveMode = effectiveInferenceMode(mode, simulateDeadZone, cloudModel)
        val startNs = System.nanoTime()

        val prompt = """
            Structure this field technician note into JSON ONLY:
            {"equipment":"name","trade":"hvac"|"plumbing"|"electrical","urgency":"routine"|"urgent"|"emergency","parts_needed":["part 1"],"customer_summary":"1-2 sentences","redacted_text":"sanitized note"}
            Note: ${redacted.take(1500)}
        """.trimIndent()

        return try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = cloudModel,
                onDeviceConfig = OnDeviceConfig(mode = effectiveMode, maxOutputTokens = 320),
            )
            val response = model.generateContent(prompt)
            val latencyMs = elapsedMsSince(startNs)
            val isOnDevice = response.inferenceSource == InferenceSource.ON_DEVICE
            val source = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD
            val modelLabel = if (isOnDevice) ON_DEVICE_MODEL_LABEL else cloudModel
            val usage = response.usageMetadata
            val meta = HybridResultMeta(
                source = source,
                model = modelLabel,
                latencyMs = latencyMs,
                promptTokens = usage?.promptTokenCount,
                outputTokens = usage?.candidatesTokenCount,
                totalTokens = usage?.totalTokenCount,
            )
            val parsed = SiteSightJsonParser.parseFieldNote(
                text = response.text.orEmpty(),
                meta = meta,
                originalRedacted = redacted,
            ) ?: throw HybridAiException(
                kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                requestedMode = effectiveMode.modeName(),
                attemptedModel = modelLabel,
                message = "Firebase AI Logic ($modelLabel) returned an unstructured field-note response.",
            )

            logTelemetrySafe(
                source = source,
                task = "deadzone_field_note",
                model = modelLabel,
                latencyMs = latencyMs,
                mode = mode.wireValue,
                totalTokens = usage?.totalTokenCount,
                usageContractorId = usageContractorId,
                promptChars = prompt.length,
                outputChars = response.text.orEmpty().length,
            )
            parsed
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            throw mapToHybridAiException(t, effectiveMode, cloudModel, simulateDeadZone)
        }
    }

    @OptIn(PublicPreviewAPI::class)
    suspend fun diagnoseEquipmentBitmap(
        bitmap: Bitmap,
        note: String,
        mode: HybridModeOption,
        simulateDeadZone: Boolean,
        usageContractorId: String? = null,
    ): VisionDiagnosis {
        val redactedNote = SiteSightJsonParser.scrubSensitiveInfo(note)
        val visionModel = cloudVisionModel()
        if (simulateDeadZone && mode != HybridModeOption.ONLY_ON_DEVICE) {
            throw HybridAiException(
                kind = HybridAiErrorKind.OFFLINE_CLOUD_BLOCKED,
                requestedMode = mode.wireValue,
                attemptedModel = visionModel,
                message = "Dead-Zone Simulator is ON: Cloud Gemini vision ($visionModel) is paused while offline.",
            )
        }
        val effectiveMode = if (mode == HybridModeOption.ONLY_ON_DEVICE) {
            InferenceMode.ONLY_ON_DEVICE
        } else {
            mode.inferenceMode
        }
        val startNs = System.nanoTime()

        val prompt = """
            Analyze this HVAC, plumbing, or electrical equipment photo and technician note.
            Return ONLY JSON:
            {"equipment":"identified unit","issue":"observed fault","uncertainty":"what must be verified with a meter or gauge","recommended_actions":["step 1","step 2"],"estimated_good_cents":19500,"estimated_better_cents":34500,"estimated_best_cents":59000,"review_required":true}
            Note: ${redactedNote.ifBlank { "Inspect nameplate, wiring, corrosion, and wear." }}
        """.trimIndent()

        return try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = visionModel,
                onDeviceConfig = OnDeviceConfig(mode = effectiveMode, maxOutputTokens = 512),
            )
            val input = content {
                image(bitmap)
                text(prompt)
            }
            val response = model.generateContent(input)
            val latencyMs = elapsedMsSince(startNs)
            val isOnDevice = response.inferenceSource == InferenceSource.ON_DEVICE
            val source = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD
            val modelLabel = if (isOnDevice) ON_DEVICE_MODEL_LABEL else visionModel
            val usage = response.usageMetadata
            val meta = HybridResultMeta(
                source = source,
                model = modelLabel,
                latencyMs = latencyMs,
                promptTokens = usage?.promptTokenCount,
                outputTokens = usage?.candidatesTokenCount,
                totalTokens = usage?.totalTokenCount,
            )
            val parsed = SiteSightJsonParser.parseVisionDiagnosis(response.text.orEmpty(), meta)
                ?: throw HybridAiException(
                    kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                    requestedMode = effectiveMode.modeName(),
                    attemptedModel = modelLabel,
                    message = "Firebase AI Logic ($modelLabel) returned an unstructured vision diagnosis.",
                )

            logTelemetrySafe(
                source = source,
                task = "vision_diagnosis",
                model = modelLabel,
                latencyMs = latencyMs,
                mode = mode.wireValue,
                totalTokens = usage?.totalTokenCount,
                usageContractorId = usageContractorId,
                promptChars = prompt.length,
                outputChars = response.text.orEmpty().length,
            )
            parsed
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            throw mapToHybridAiException(t, effectiveMode, visionModel, simulateDeadZone)
        }
    }

    /**
     * Smart Document Complexity Escalator:
     * Uses `complex_prompt_char_threshold` from Remote Config (default 1200 chars):
     * - `<= 1200` chars -> `PREFER_ON_DEVICE` (Gemini Nano via Android AICore)
     * - `> 1200` chars -> `PREFER_IN_CLOUD` (`gemini-3.5-flash`) when online, or chunked `ONLY_ON_DEVICE` when offline.
     */
    @OptIn(PublicPreviewAPI::class)
    suspend fun analyzeServiceManualOrNote(
        documentText: String,
        simulateDeadZone: Boolean = false,
        requestedMode: HybridModeOption? = null,
        usageContractorId: String? = null,
    ): ManualAnalysisOutput {
        val scrubbed = if (shouldPrivacyScrub()) {
            SiteSightJsonParser.scrubSensitiveInfo(documentText)
        } else {
            documentText
        }
        if (scrubbed.isBlank()) {
            throw HybridAiException(
                kind = HybridAiErrorKind.INFERENCE_FAILED,
                requestedMode = (requestedMode ?: HybridModeOption.PREFER_ON_DEVICE).wireValue,
                attemptedModel = cloudFastModel(),
                message = "Service manual or field document text cannot be empty.",
            )
        }

        val decision = selectEscalationRoute(
            documentText = scrubbed,
            simulateDeadZone = simulateDeadZone,
            requestedMode = requestedMode,
        )
        val targetCloudModel = if (decision.escalatedToCloud) cloudVisionModel() else cloudFastModel()
        val effectiveMode = effectiveInferenceMode(decision.mode, simulateDeadZone, targetCloudModel)
        val startNs = System.nanoTime()

        return try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = targetCloudModel,
                onDeviceConfig = OnDeviceConfig(
                    mode = effectiveMode,
                    maxOutputTokens = 512,
                ),
            )

            val synthesisSourceText = if (decision.requiresOfflineChunking) {
                val chunks = SiteSightJsonParser.chunkDocumentForOnDevice(
                    documentText = scrubbed,
                    maxChunkChars = decision.thresholdChars.coerceAtMost(1000),
                ).take(4)
                val digests = chunks.mapIndexed { index, chunk ->
                    val chunkPrompt = """
                        Summarize technical specs, fault codes, and safety warnings from section ${index + 1}/${chunks.size} in 2 concise bullet points:
                        $chunk
                    """.trimIndent()
                    val chunkResp = model.generateContent(chunkPrompt)
                    val chunkText = chunkResp.text?.trim().orEmpty()
                    recordUsageSafe(
                        contractorId = usageContractorId,
                        source = if (chunkResp.inferenceSource == InferenceSource.ON_DEVICE) {
                            HybridResultMeta.SOURCE_ON_DEVICE
                        } else {
                            HybridResultMeta.SOURCE_IN_CLOUD
                        },
                        tokens = TokenUsage.resolve(chunkResp.usageMetadata?.totalTokenCount, chunkPrompt.length, chunkText.length),
                    )
                    chunkText
                }
                digests.joinToString("\n")
            } else {
                scrubbed.take(12_000)
            }

            val finalPrompt = """
                Analyze this HVAC, plumbing, or electrical service manual excerpt or technical note.
                Return ONLY JSON with keys:
                {"title":"equipment or manual section","trade":"hvac"|"plumbing"|"electrical","key_findings":["finding 1","finding 2"],"safety_warnings":["warning 1"],"recommended_procedure":["step 1","step 2","step 3"]}
                Document:
                $synthesisSourceText
            """.trimIndent()

            val response = model.generateContent(finalPrompt)
            val latencyMs = elapsedMsSince(startNs)
            val isOnDevice = response.inferenceSource == InferenceSource.ON_DEVICE
            val source = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD
            val modelLabel = if (isOnDevice) ON_DEVICE_MODEL_LABEL else targetCloudModel
            val usage = response.usageMetadata
            val meta = HybridResultMeta(
                source = source,
                model = modelLabel,
                latencyMs = latencyMs,
                promptTokens = usage?.promptTokenCount,
                outputTokens = usage?.candidatesTokenCount,
                totalTokens = usage?.totalTokenCount,
                note = decision.reason,
            )

            val parsed = SiteSightJsonParser.parseManualAnalysis(
                text = response.text.orEmpty(),
                decision = decision,
                meta = meta,
            ) ?: throw HybridAiException(
                kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                requestedMode = effectiveMode.modeName(),
                attemptedModel = modelLabel,
                message = "Firebase AI Logic ($modelLabel) returned an unstructured manual analysis response.",
            )

            logTelemetrySafe(
                source = source,
                task = "service_manual_escalator",
                model = modelLabel,
                latencyMs = latencyMs,
                mode = decision.mode.wireValue,
                totalTokens = usage?.totalTokenCount,
                usageContractorId = usageContractorId,
                promptChars = finalPrompt.length,
                outputChars = response.text.orEmpty().length,
            )
            parsed
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            throw mapToHybridAiException(t, effectiveMode, targetCloudModel, simulateDeadZone)
        }
    }

    /**
     * Token-Streaming Repair Guide:
     * Streams lockout/tagout & repair procedure tokens incrementally via `model.generateContentStream(prompt)`.
     */
    @OptIn(PublicPreviewAPI::class)
    fun streamSafetyProcedure(
        prompt: String,
        mode: HybridModeOption = HybridModeOption.PREFER_ON_DEVICE,
        simulateDeadZone: Boolean = false,
        usageContractorId: String? = null,
    ): Flow<StreamingSafetyChunk> = flow {
        val cloudModel = cloudFastModel()
        if (prompt.isBlank()) {
            throw HybridAiException(
                kind = HybridAiErrorKind.INFERENCE_FAILED,
                requestedMode = mode.wireValue,
                attemptedModel = cloudModel,
                message = "Enter an equipment repair or lockout/tagout scenario to stream.",
            )
        }
        val safePrompt = if (shouldPrivacyScrub()) {
            SiteSightJsonParser.scrubSensitiveInfo(prompt)
        } else {
            prompt
        }
        val effectiveMode = effectiveInferenceMode(mode, simulateDeadZone, cloudModel)
        val startNs = System.nanoTime()

        val formattedPrompt = """
            You are a certified HVAC, plumbing, and electrical safety lead.
            Provide a concise, numbered Lockout/Tagout & Field Repair Safety Procedure for:
            ${safePrompt.take(2000)}
            Include: 1) PPE & hazard check, 2) Energy/water/gas isolation verification, 3) Safe repair & test steps.
        """.trimIndent()

        try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = cloudModel,
                onDeviceConfig = OnDeviceConfig(
                    mode = effectiveMode,
                    maxOutputTokens = 512,
                ),
            )

            val accumulated = StringBuilder()
            var chunkIndex = 0
            var resolvedSource = HybridResultMeta.SOURCE_ON_DEVICE
            var resolvedModel = cloudModel
            var latestTotalTokens: Int? = null

            model.generateContentStream(formattedPrompt).collect { chunk ->
                val isOnDevice = chunk.inferenceSource == InferenceSource.ON_DEVICE
                resolvedSource = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD
                resolvedModel = if (isOnDevice) ON_DEVICE_MODEL_LABEL else cloudModel
                chunk.usageMetadata?.totalTokenCount?.takeIf { it > 0 }?.let {
                    latestTotalTokens = it
                }
                val piece = chunk.text.orEmpty()
                if (piece.isNotEmpty()) {
                    accumulated.append(piece)
                    chunkIndex++
                    emit(
                        StreamingSafetyChunk(
                            deltaText = piece,
                            accumulatedText = accumulated.toString(),
                            chunkIndex = chunkIndex,
                            source = resolvedSource,
                            model = resolvedModel,
                            elapsedMs = elapsedMsSince(startNs),
                            totalTokens = latestTotalTokens,
                            isComplete = false,
                        ),
                    )
                }
            }

            if (accumulated.isEmpty()) {
                throw HybridAiException(
                    kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                    requestedMode = effectiveMode.modeName(),
                    attemptedModel = resolvedModel,
                    message = "Firebase AI Logic ($resolvedModel) stream finished without emitting repair guide tokens.",
                )
            }

            val totalMs = elapsedMsSince(startNs)
            logTelemetrySafe(
                source = resolvedSource,
                task = "stream_safety_procedure",
                model = resolvedModel,
                latencyMs = totalMs,
                mode = mode.wireValue,
                totalTokens = latestTotalTokens,
                usageContractorId = usageContractorId,
                promptChars = formattedPrompt.length,
                outputChars = accumulated.length,
            )
            emit(
                StreamingSafetyChunk(
                    deltaText = "",
                    accumulatedText = accumulated.toString(),
                    chunkIndex = chunkIndex,
                    source = resolvedSource,
                    model = resolvedModel,
                    elapsedMs = totalMs,
                    totalTokens = latestTotalTokens,
                    isComplete = true,
                ),
            )
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            throw mapToHybridAiException(t, effectiveMode, cloudModel, simulateDeadZone)
        }
    }

    /**
     * Side-by-Side On-Device vs Cloud Race:
     * Executes the exact same triage prompt concurrently with `InferenceMode.ONLY_ON_DEVICE` and
     * `InferenceMode.ONLY_IN_CLOUD`, comparing latency (`ms`), `InferenceSource`, and token usage,
     * and logging both legs to Firestore `telemetry`.
     */
    @OptIn(PublicPreviewAPI::class)
    suspend fun runHybridRace(
        prompt: String,
        simulateDeadZone: Boolean = false,
        usageContractorId: String? = null,
    ): HybridRaceResult = coroutineScope {
        val safePrompt = if (shouldPrivacyScrub()) {
            SiteSightJsonParser.scrubSensitiveInfo(prompt)
        } else {
            prompt
        }.trim()

        val cloudModel = cloudFastModel()
        if (safePrompt.isBlank()) {
            throw HybridAiException(
                kind = HybridAiErrorKind.INFERENCE_FAILED,
                requestedMode = "hybrid_race",
                attemptedModel = cloudModel,
                message = "Race prompt cannot be empty.",
            )
        }

        val raceInstruction = """
            Classify this field service dispatch issue and return ONLY JSON:
            {"service_type":"hvac"|"plumbing"|"electrical","urgency":"routine"|"urgent"|"emergency","summary":"one concise sentence","recommended_next_step":"short dispatch action"}
            Issue: ${safePrompt.take(1200)}
        """.trimIndent()

        val onDeviceDeferred = async {
            executeRaceLeg(
                label = "Gemini Nano (AICore)",
                option = HybridModeOption.ONLY_ON_DEVICE,
                cloudModelName = cloudModel,
                racePrompt = raceInstruction,
                simulateDeadZone = simulateDeadZone,
                usageContractorId = usageContractorId,
            )
        }
        val cloudDeferred = async {
            executeRaceLeg(
                label = "Cloud Gemini ($cloudModel)",
                option = HybridModeOption.ONLY_IN_CLOUD,
                cloudModelName = cloudModel,
                racePrompt = raceInstruction,
                simulateDeadZone = simulateDeadZone,
                usageContractorId = usageContractorId,
            )
        }

        val onDeviceLeg = onDeviceDeferred.await()
        val cloudLeg = cloudDeferred.await()

        if (!onDeviceLeg.succeeded && !cloudLeg.succeeded) {
            throw HybridAiException(
                kind = HybridAiErrorKind.INFERENCE_FAILED,
                requestedMode = "only_on_device_vs_only_in_cloud",
                attemptedModel = cloudModel,
                message = "Both race legs failed — On-Device: ${onDeviceLeg.errorMessage ?: "unavailable"} | Cloud: ${cloudLeg.errorMessage ?: "unavailable"}",
            )
        }

        val (winner, summary) = when {
            onDeviceLeg.succeeded && cloudLeg.succeeded -> {
                if (onDeviceLeg.latencyMs <= cloudLeg.latencyMs) {
                    val speedup = cloudLeg.latencyMs.toDouble() / onDeviceLeg.latencyMs.coerceAtLeast(1L).toDouble()
                    "ON_DEVICE" to String.format(
                        Locale.US,
                        "ON_DEVICE won in %dms vs %dms (%.1fx faster, $0.00 local cost, %d vs %d tokens).",
                        onDeviceLeg.latencyMs,
                        cloudLeg.latencyMs,
                        speedup,
                        onDeviceLeg.totalTokens,
                        cloudLeg.totalTokens,
                    )
                } else {
                    val speedup = onDeviceLeg.latencyMs.toDouble() / cloudLeg.latencyMs.coerceAtLeast(1L).toDouble()
                    "IN_CLOUD" to String.format(
                        Locale.US,
                        "IN_CLOUD won in %dms vs %dms (%.1fx faster); ON_DEVICE cost $0.00 with zero network bytes.",
                        cloudLeg.latencyMs,
                        onDeviceLeg.latencyMs,
                        speedup,
                    )
                }
            }
            onDeviceLeg.succeeded -> {
                "ON_DEVICE" to "ON_DEVICE completed in ${onDeviceLeg.latencyMs}ms (${onDeviceLeg.totalTokens} tokens, $0.00); Cloud leg unavailable (${cloudLeg.errorMessage})."
            }
            else -> {
                "IN_CLOUD" to "IN_CLOUD (${cloudLeg.model}) completed in ${cloudLeg.latencyMs}ms (${cloudLeg.totalTokens} tokens); On-Device AICore unavailable (${onDeviceLeg.errorMessage})."
            }
        }

        HybridRaceResult(
            prompt = safePrompt,
            onDeviceLeg = onDeviceLeg,
            cloudLeg = cloudLeg,
            winnerLabel = winner,
            speedupSummary = summary,
        )
    }

    @OptIn(PublicPreviewAPI::class)
    private suspend fun executeRaceLeg(
        label: String,
        option: HybridModeOption,
        cloudModelName: String,
        racePrompt: String,
        simulateDeadZone: Boolean,
        usageContractorId: String?,
    ): HybridRaceLegResult {
        val startNs = System.nanoTime()
        return try {
            val mode = effectiveInferenceMode(option, simulateDeadZone, cloudModelName)
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = cloudModelName,
                onDeviceConfig = OnDeviceConfig(
                    mode = mode,
                    maxOutputTokens = 256,
                ),
            )
            val response = model.generateContent(racePrompt)
            val latencyMs = elapsedMsSince(startNs)
            val sourceEnum = response.inferenceSource
            val isOnDevice = sourceEnum == InferenceSource.ON_DEVICE
            val sourceWire = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD
            val modelUsed = if (isOnDevice) ON_DEVICE_MODEL_LABEL else cloudModelName

            val usage = response.usageMetadata
            val countedInputTokens = usage?.promptTokenCount?.takeIf { it > 0 }
                ?: runCatching { model.countTokens(racePrompt).totalTokens }.getOrDefault(0)
            val outputTokens = usage?.candidatesTokenCount ?: 0
            val totalTokens = usage?.totalTokenCount?.takeIf { it > 0 } ?: (countedInputTokens + outputTokens)

            val rawText = response.text?.trim().orEmpty()
            if (rawText.isBlank()) {
                throw HybridAiException(
                    kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                    requestedMode = option.wireValue,
                    attemptedModel = modelUsed,
                    message = "Empty response from $modelUsed.",
                )
            }
            val parsedSummary = SiteSightJsonParser.parseTriage(rawText)?.let {
                "${it.serviceType.displayLabel} (${it.urgency.displayLabel}): ${it.summary}"
            } ?: rawText.take(180)

            val estimatedCostUsd = if (isOnDevice) {
                0.0
            } else {
                // Approximate Gemini Flash-Lite token pricing ($0.10 / 1M input, $0.40 / 1M output)
                (countedInputTokens * 0.0000001) + (outputTokens * 0.0000004)
            }

            logTelemetrySafe(
                source = sourceWire,
                task = "hybrid_race",
                model = modelUsed,
                latencyMs = latencyMs,
                mode = option.wireValue,
                totalTokens = totalTokens,
                usageContractorId = usageContractorId,
                promptChars = racePrompt.length,
                outputChars = rawText.length,
            )

            HybridRaceLegResult(
                label = label,
                requestedMode = option,
                succeeded = true,
                inferenceSource = sourceEnum.sourceName(),
                sourceWire = sourceWire,
                model = modelUsed,
                latencyMs = latencyMs,
                promptTokens = countedInputTokens,
                outputTokens = outputTokens,
                totalTokens = totalTokens,
                estimatedCostUsd = estimatedCostUsd,
                summaryOutput = parsedSummary,
            )
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            val mapped = mapToHybridAiException(t, option.inferenceMode, cloudModelName, simulateDeadZone)
            val isOnDeviceLeg = option == HybridModeOption.ONLY_ON_DEVICE
            HybridRaceLegResult(
                label = label,
                requestedMode = option,
                succeeded = false,
                inferenceSource = if (isOnDeviceLeg) InferenceSource.ON_DEVICE.sourceName() else InferenceSource.IN_CLOUD.sourceName(),
                sourceWire = if (isOnDeviceLeg) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD,
                model = if (isOnDeviceLeg) ON_DEVICE_MODEL_LABEL else cloudModelName,
                latencyMs = elapsedMsSince(startNs),
                errorMessage = mapped.message,
            )
        }
    }

    @OptIn(PublicPreviewAPI::class)
    private fun mapToHybridAiException(
        t: Throwable,
        mode: InferenceMode,
        attemptedModel: String,
        simulateDeadZone: Boolean,
    ): HybridAiException {
        if (t is HybridAiException) return t
        val modeLabel = mode.modeName()
        return when {
            simulateDeadZone && mode == InferenceMode.ONLY_IN_CLOUD -> HybridAiException(
                kind = HybridAiErrorKind.OFFLINE_CLOUD_BLOCKED,
                requestedMode = modeLabel,
                attemptedModel = attemptedModel,
                message = "Dead-Zone Simulator is active: Cloud Gemini ($attemptedModel) cannot be reached while offline.",
                cause = t,
            )
            t is FirebaseAIOnDeviceNotAvailableException ||
                t is FirebaseAIOnDeviceInvalidRequestException ||
                mode == InferenceMode.ONLY_ON_DEVICE -> HybridAiException(
                kind = HybridAiErrorKind.ON_DEVICE_UNAVAILABLE,
                requestedMode = modeLabel,
                attemptedModel = ON_DEVICE_MODEL_LABEL,
                message = "Android AICore / Gemini Nano unavailable for $modeLabel: ${t.message ?: t::class.simpleName}. Run on an AICore-enabled device or select Prefer On-Device / Prefer In-Cloud.",
                cause = t,
            )
            t.isAppCheckRejection() -> HybridAiException(
                kind = HybridAiErrorKind.APP_CHECK_BLOCKED,
                requestedMode = modeLabel,
                attemptedModel = attemptedModel,
                message = "Cloud AI ($attemptedModel) was blocked by Firebase App Check: this build could not get a valid App Check token. Install a Play-distributed build or register this device's App Check debug token.",
                cause = t,
            )
            t is InvalidAPIKeyException ||
                t is APINotConfiguredException ||
                t is ServiceDisabledException ||
                (t is IllegalStateException && t.message?.contains("FirebaseApp", ignoreCase = true) == true) -> HybridAiException(
                kind = HybridAiErrorKind.FIREBASE_NOT_CONFIGURED,
                requestedMode = modeLabel,
                attemptedModel = attemptedModel,
                message = "Firebase AI Logic is not configured on this build (${t.message ?: t::class.simpleName}). Provide a valid app/google-services.json.",
                cause = t,
            )
            else -> HybridAiException(
                kind = HybridAiErrorKind.INFERENCE_FAILED,
                requestedMode = modeLabel,
                attemptedModel = attemptedModel,
                message = "Firebase AI Logic ($modeLabel • $attemptedModel) failed: ${t.message ?: t::class.simpleName}",
                cause = t,
            )
        }
    }

    @OptIn(PublicPreviewAPI::class)
    private fun InferenceMode.modeName(): String = when (this) {
        InferenceMode.PREFER_ON_DEVICE -> "PREFER_ON_DEVICE"
        InferenceMode.ONLY_ON_DEVICE -> "ONLY_ON_DEVICE"
        InferenceMode.PREFER_IN_CLOUD -> "PREFER_IN_CLOUD"
        InferenceMode.ONLY_IN_CLOUD -> "ONLY_IN_CLOUD"
        else -> toString()
    }

    @OptIn(PublicPreviewAPI::class)
    private fun InferenceSource.sourceName(): String = when (this) {
        InferenceSource.ON_DEVICE -> "ON_DEVICE"
        InferenceSource.IN_CLOUD -> "IN_CLOUD"
        else -> toString()
    }

    private fun elapsedMsSince(startNs: Long): Long =
        ((System.nanoTime() - startNs) / 1_000_000L).coerceAtLeast(1L)

    private suspend fun logTelemetrySafe(
        source: String,
        task: String,
        model: String,
        latencyMs: Long,
        mode: String,
        totalTokens: Int? = null,
        usageContractorId: String? = null,
        promptChars: Int = 0,
        outputChars: Int = 0,
    ) {
        val tokens = TokenUsage.resolve(totalTokens, promptChars, outputChars)
        runCatching {
            repository.logTelemetry(
                source = source,
                task = task,
                model = model,
                latencyMs = latencyMs,
                mode = mode,
                totalTokens = tokens.total.coerceAtMost(Int.MAX_VALUE.toLong()).toInt(),
                contractorId = usageContractorId,
                tokensEstimated = tokens.estimated,
            )
        }
        recordUsageSafe(usageContractorId, source, tokens)
    }

    private fun recordUsageSafe(contractorId: String?, source: String, tokens: TokenCount) {
        if (contractorId.isNullOrBlank()) return
        runCatching {
            repository.recordTokenUsage(
                contractorId = contractorId,
                onDevice = source == HybridResultMeta.SOURCE_ON_DEVICE,
                tokens = tokens.total,
            )
        }
    }

    @OptIn(PublicPreviewAPI::class)
    private suspend fun cloudText(
        modelName: String,
        task: String,
        maxOutputTokens: Int,
        input: Content,
        promptChars: Int,
        usageContractorId: String?,
    ): String {
        val startNs = System.nanoTime()
        return try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = modelName,
                onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_IN_CLOUD, maxOutputTokens = maxOutputTokens),
            )
            val response = model.generateContent(input)
            val text = response.text?.trim().orEmpty()
            if (text.isEmpty()) {
                throw HybridAiException(
                    kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                    requestedMode = "ONLY_IN_CLOUD",
                    attemptedModel = modelName,
                    message = "Gemini ($modelName) returned an empty answer.",
                )
            }
            logTelemetrySafe(
                source = HybridResultMeta.SOURCE_IN_CLOUD,
                task = task,
                model = modelName,
                latencyMs = elapsedMsSince(startNs),
                mode = "only_in_cloud",
                totalTokens = response.usageMetadata?.totalTokenCount,
                usageContractorId = usageContractorId,
                promptChars = promptChars,
                outputChars = text.length,
            )
            text
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            throw mapToHybridAiException(t, InferenceMode.ONLY_IN_CLOUD, modelName, simulateDeadZone = false)
        }
    }

    private fun scaledForUpload(bitmap: Bitmap): Bitmap {
        val longest = maxOf(bitmap.width, bitmap.height)
        if (longest <= MAX_HELP_IMAGE_PX) return bitmap
        val scale = MAX_HELP_IMAGE_PX.toFloat() / longest
        return Bitmap.createScaledBitmap(
            bitmap,
            (bitmap.width * scale).toInt().coerceAtLeast(1),
            (bitmap.height * scale).toInt().coerceAtLeast(1),
            true,
        )
    }

    @OptIn(PublicPreviewAPI::class)
    suspend fun techHelp(
        photos: List<Bitmap>,
        question: String,
        jobContext: String?,
        trade: ServiceTrade,
        online: Boolean,
        usageContractorId: String? = null,
    ): TechHelpAnswer {
        val hasPhotos = photos.isNotEmpty()
        if (hasPhotos && !online) {
            throw HybridAiException(
                kind = HybridAiErrorKind.OFFLINE_CLOUD_BLOCKED,
                requestedMode = "ONLY_IN_CLOUD",
                attemptedModel = cloudVisionModel(),
                message = "Photo questions need a connection. Remove the photos to ask Gemini Nano on this phone.",
            )
        }
        val prompt = buildString {
            appendLine("You are a senior ${trade.displayLabel.lowercase()} technician helping a contractor on site.")
            appendLine(if (hasPhotos) "Look at the photos and answer the question with short numbered steps." else "Answer the question with short numbered steps.")
            appendLine("Start with any safety step (power off, water off, lockout) that applies. Say what to measure or check before replacing parts. Keep it under 12 steps.")
            if (!jobContext.isNullOrBlank()) appendLine("Job context: ${SiteSightJsonParser.scrubSensitiveInfo(jobContext).take(1200)}")
            append("Question: ${SiteSightJsonParser.scrubSensitiveInfo(question).take(1500).ifBlank { "What am I looking at and what should I do next?" }}")
        }
        if (hasPhotos) {
            val input = content {
                photos.take(MAX_HELP_PHOTOS).forEach { image(scaledForUpload(it)) }
                text(prompt)
            }
            val startNs = System.nanoTime()
            val text = withTimeoutOrNull(TECH_HELP_TIMEOUT_MS) {
                cloudText(cloudVisionModel(), "tech_help", 900, input, prompt.length, usageContractorId)
            } ?: throw techHelpTimeout("ONLY_IN_CLOUD", cloudVisionModel())
            return TechHelpAnswer(text, HybridResultMeta.SOURCE_IN_CLOUD, elapsedMsSince(startNs))
        }

        val mode = if (online) InferenceMode.PREFER_ON_DEVICE else InferenceMode.ONLY_ON_DEVICE
        val cloudModel = cloudFastModel()
        val startNs = System.nanoTime()
        return try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = cloudModel,
                onDeviceConfig = OnDeviceConfig(mode = mode, maxOutputTokens = 900),
            )
            val response = withTimeoutOrNull(TECH_HELP_TIMEOUT_MS) { model.generateContent(prompt) }
                ?: throw techHelpTimeout(mode.modeName(), cloudModel)
            val isOnDevice = response.inferenceSource == InferenceSource.ON_DEVICE
            val source = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD
            val text = response.text?.trim().orEmpty()
            if (text.isEmpty()) {
                throw HybridAiException(
                    kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                    requestedMode = mode.modeName(),
                    attemptedModel = if (isOnDevice) ON_DEVICE_MODEL_LABEL else cloudModel,
                    message = "Gemini returned an empty answer.",
                )
            }
            val latencyMs = elapsedMsSince(startNs)
            logTelemetrySafe(
                source = source,
                task = "tech_help_text",
                model = if (isOnDevice) ON_DEVICE_MODEL_LABEL else cloudModel,
                latencyMs = latencyMs,
                mode = if (online) "prefer_on_device" else "only_on_device",
                totalTokens = response.usageMetadata?.totalTokenCount,
                usageContractorId = usageContractorId,
                promptChars = prompt.length,
                outputChars = text.length,
            )
            TechHelpAnswer(text, source, latencyMs)
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            if (t is HybridAiException) throw t
            throw mapToHybridAiException(t, mode, cloudModel, simulateDeadZone = !online)
        }
    }

    private fun techHelpTimeout(mode: String, model: String) = HybridAiException(
        kind = HybridAiErrorKind.INFERENCE_FAILED,
        requestedMode = mode,
        attemptedModel = model,
        message = "Tech Help timed out after ${TECH_HELP_TIMEOUT_MS / 1000}s. Try again.",
    )

    suspend fun draftAgentMessage(
        instruction: String,
        contractorName: String,
        customerName: String,
        trade: ServiceTrade,
        usageContractorId: String? = null,
    ): String {
        val prompt = """
            You write chat messages for $contractorName, a ${trade.displayLabel.lowercase()} contractor, to their customer ${customerName.ifBlank { "the customer" }}.
            Turn the contractor's instruction into one short, friendly, customer-facing message (at most 3 sentences).
            Speak as $contractorName's assistant. Do not invent prices, times or facts that are not in the instruction. No phone numbers.
            Reply with the message text only.
            Instruction: ${instruction.trim().take(800)}
        """.trimIndent()
        return cloudText(cloudFastModel(), "contractor_agent_message", 220, content { text(prompt) }, prompt.length, usageContractorId)
            .trim().trim('"').take(600)
    }

    @OptIn(PublicPreviewAPI::class)
    suspend fun summarizeCall(
        callerWords: List<String>,
        trade: ServiceTrade,
        contractorName: String,
        mode: HybridModeOption,
        simulateDeadZone: Boolean,
        usageContractorId: String? = null,
    ): Pair<String, String> {
        val cloudModel = cloudFastModel()
        val effectiveMode = effectiveInferenceMode(mode, simulateDeadZone, cloudModel)
        val startNs = System.nanoTime()
        val prompt = ClientFlowText.callSummaryPrompt(
            callerWords.map { SiteSightJsonParser.scrubSensitiveInfo(it) },
            trade.displayLabel,
            contractorName,
        )
        return try {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = cloudModel,
                onDeviceConfig = OnDeviceConfig(mode = effectiveMode, maxOutputTokens = 120),
            )
            val response = model.generateContent(prompt)
            val isOnDevice = response.inferenceSource == InferenceSource.ON_DEVICE
            val modelLabel = if (isOnDevice) ON_DEVICE_MODEL_LABEL else cloudModel
            val parsed = ClientFlowText.parseCallSummary(response.text.orEmpty())
                ?: throw HybridAiException(
                    kind = HybridAiErrorKind.MALFORMED_MODEL_RESPONSE,
                    requestedMode = effectiveMode.modeName(),
                    attemptedModel = modelLabel,
                    message = "Firebase AI Logic ($modelLabel) returned no call summary.",
                )
            logTelemetrySafe(
                source = if (isOnDevice) HybridResultMeta.SOURCE_ON_DEVICE else HybridResultMeta.SOURCE_IN_CLOUD,
                task = "ai_call_summary",
                model = modelLabel,
                latencyMs = elapsedMsSince(startNs),
                mode = mode.wireValue,
                totalTokens = response.usageMetadata?.totalTokenCount,
                usageContractorId = usageContractorId,
                promptChars = prompt.length,
                outputChars = response.text.orEmpty().length,
            )
            parsed
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            throw mapToHybridAiException(t, effectiveMode, cloudModel, simulateDeadZone)
        }
    }

    suspend fun parseBillItems(spoken: String, usageContractorId: String? = null): List<BillLineItem> {
        val prompt = """
            Turn this contractor's note into bill line items.
            Return ONLY a JSON array like [{"label":"20A breaker","qty":1,"unit_cents":5000}].
            Prices are US dollars; convert to integer cents. Use qty 1 when not given.
            Note: ${spoken.trim().take(600)}
        """.trimIndent()
        val raw = cloudText(cloudFastModel(), "bill_item_parse", 300, content { text(prompt) }, prompt.length, usageContractorId)
        val json = raw.substringAfter('[', "").substringBeforeLast(']', "")
        if (json.isBlank()) return emptyList()
        val array = JSONArray("[$json]")
        return (0 until array.length()).mapNotNull { i ->
            val obj = array.optJSONObject(i) ?: return@mapNotNull null
            val label = obj.optString("label").trim()
            if (label.isEmpty()) return@mapNotNull null
            val qty = obj.optDouble("qty", 1.0)
            BillLineItem(
                label = label,
                qty = if (qty.isNaN() || qty <= 0.0) 1.0 else qty,
                unitCents = obj.optLong("unit_cents", 0L).coerceAtLeast(0L),
                kind = LineKinds.OTHER,
            )
        }
    }

    fun buildQuoteTiers(quote: QuoteItem): List<QuoteTierOption> =
        Companion.buildQuoteTiers(quote)

    fun buildQuoteTiers(
        laborCents: Long,
        partsCents: Long,
        trade: ServiceTrade = ServiceTrade.HVAC,
        partLabels: List<String> = emptyList(),
    ): List<QuoteTierOption> = Companion.buildQuoteTiers(
        laborCents = laborCents,
        partsCents = partsCents,
        trade = trade,
        partLabels = partLabels,
    )

    fun rankCrewMembers(
        crew: List<CrewMember>,
        requiredTrade: ServiceTrade,
        urgency: UrgencyLevel = UrgencyLevel.ROUTINE,
        requiredSkus: List<String> = emptyList(),
    ): List<RankedCrewMember> = Companion.rankCrewMembers(
        crew = crew,
        requiredTrade = requiredTrade,
        urgency = urgency,
        requiredSkus = requiredSkus,
    )

    companion object {
        const val DEFAULT_CLOUD_FAST_MODEL = "gemini-3.5-flash-lite"
        const val DEFAULT_CLOUD_VISION_MODEL = "gemini-3.5-flash"
        const val ON_DEVICE_MODEL_LABEL = "gemini-nano-aicore"
        const val MAX_HELP_PHOTOS = 4
        const val TECH_HELP_TIMEOUT_MS = 45_000L
        const val MAX_HELP_IMAGE_PX = 1280

        fun buildQuoteTiers(quote: QuoteItem): List<QuoteTierOption> =
            com.sitesight.hybrid.model.buildQuoteTiers(quote)

        fun buildQuoteTiers(
            laborCents: Long,
            partsCents: Long,
            trade: ServiceTrade = ServiceTrade.HVAC,
            partLabels: List<String> = emptyList(),
        ): List<QuoteTierOption> = com.sitesight.hybrid.model.buildQuoteTiers(
            laborCents = laborCents,
            partsCents = partsCents,
            trade = trade,
            partLabels = partLabels,
        )

        fun rankCrewMembers(
            crew: List<CrewMember>,
            requiredTrade: ServiceTrade,
            urgency: UrgencyLevel = UrgencyLevel.ROUTINE,
            requiredSkus: List<String> = emptyList(),
        ): List<RankedCrewMember> = com.sitesight.hybrid.model.rankCrewMembers(
            crew = crew,
            requiredTrade = requiredTrade,
            urgency = urgency,
            requiredSkus = requiredSkus,
        )
    }
}
