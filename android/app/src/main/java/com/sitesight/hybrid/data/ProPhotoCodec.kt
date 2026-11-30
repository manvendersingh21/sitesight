package com.sitesight.hybrid.data

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.util.Base64
import com.sitesight.hybrid.model.ProPhotos
import java.io.ByteArrayOutputStream

data class EncodedProPhoto(
    val imageData: String,
    val width: Int,
    val height: Int,
)

object ProPhotoCodec {
    const val THUMB_EDGE_PX = 320

    fun decodeUri(resolver: ContentResolver, uri: Uri, maxEdge: Int = ProPhotos.MAX_EDGE_PX): Bitmap? = runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val target = ProPhotos.scaledSize(info.size.width, info.size.height, maxEdge)
                if (target.width != info.size.width || target.height != info.size.height) {
                    decoder.setTargetSize(target.width, target.height)
                }
            }
        } else {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            val options = BitmapFactory.Options().apply {
                inSampleSize = ProPhotos.sampleSizeFor(bounds.outWidth, bounds.outHeight, maxEdge)
            }
            val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
            val degrees = resolver.openInputStream(uri)?.use { stream ->
                when (ExifInterface(stream).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                    ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                    ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                    ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                    else -> 0f
                }
            } ?: 0f
            decoded?.let { rotated(scaled(it, maxEdge), degrees) }
        }
    }.getOrNull()

    fun encode(source: Bitmap): EncodedProPhoto? {
        for (attempt in ProPhotos.encodeAttempts()) {
            val bitmap = scaled(source, attempt.maxEdge)
            val bytes = ByteArrayOutputStream().use { out ->
                if (!bitmap.compress(Bitmap.CompressFormat.JPEG, attempt.quality, out)) return null
                out.toByteArray()
            }
            val dataUrl = ProPhotos.dataUrl(Base64.encodeToString(bytes, Base64.NO_WRAP))
            if (ProPhotos.fitsLimit(dataUrl)) {
                return EncodedProPhoto(imageData = dataUrl, width = bitmap.width, height = bitmap.height)
            }
        }
        return null
    }

    fun decodeDataUrl(imageData: String, targetEdge: Int = ProPhotos.MAX_EDGE_PX): Bitmap? = runCatching {
        val payload = ProPhotos.base64Payload(imageData) ?: return@runCatching null
        val bytes = Base64.decode(payload, Base64.DEFAULT)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val options = BitmapFactory.Options().apply {
            inSampleSize = ProPhotos.sampleSizeFor(bounds.outWidth, bounds.outHeight, targetEdge)
        }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    }.getOrNull()

    private fun scaled(bitmap: Bitmap, maxEdge: Int): Bitmap {
        val target = ProPhotos.scaledSize(bitmap.width, bitmap.height, maxEdge)
        if (target.width == bitmap.width && target.height == bitmap.height) return bitmap
        return Bitmap.createScaledBitmap(bitmap, target.width, target.height, true)
    }

    private fun rotated(bitmap: Bitmap, degrees: Float): Bitmap {
        if (degrees == 0f) return bitmap
        val matrix = Matrix().apply { postRotate(degrees) }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    }
}
