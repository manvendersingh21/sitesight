package com.sitesight.hybrid.ui

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser

const val HOUSE_ASPECT = 600f / 500f

private const val HOUSE_VIEW_W = 600f
private const val HOUSE_VIEW_H = 500f

private val wallBrush = Brush.linearGradient(
    colors = listOf(Color(0xFFFFFEF8), Color(0xFFE8E9D9)),
    start = Offset(180f, 200f),
    end = Offset(350f, 440f),
)

private val roofBrush = Brush.linearGradient(
    colors = listOf(Color(0xFF3C795E), Color(0xFF164C36)),
    start = Offset(170f, 80f),
    end = Offset(470f, 220f),
)

private class HousePart(
    val path: String? = null,
    val oval: Rect? = null,
    val fill: Brush? = null,
    val stroke: Brush? = null,
    val strokeWidth: Float = 0f,
    val cap: StrokeCap = StrokeCap.Butt,
    val alpha: Float = 1f,
)

private val HOUSE_PARTS = listOf(
    HousePart(oval = Rect(85.0f, 369.0f, 521.0f, 465.0f), fill = SolidColor(Color(0xFFB7C8AB)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 0.35f),
    HousePart(path = "m112 390 196-99 212 101-198 88Z", fill = SolidColor(Color(0xFFCAD6B9)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m144 239 178 86v118l-178-87Z", fill = wallBrush, stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m322 325 146-76v117l-146 77Z", fill = SolidColor(Color(0xFFD9DFCA)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m144 239 34-110 144 73v123Z", fill = SolidColor(Color(0xFFF5F4E7)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m178 129 148-73 177 162-181 107Z", fill = roofBrush, stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m122 241 49-132 155-76 194 184-17 9L325 56l-142 73-39 124Z", fill = SolidColor(Color(0xFF164F39)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m196 132 144-69M217 153 145 190m95-17L382 97m-120 97 142-76m-120 97 142-76m-120 97 142-76m-120 97 142-76", fill = null, stroke = SolidColor(Color(0xFF7CAA89)), strokeWidth = 2.0f, cap = StrokeCap.Butt, alpha = 0.35f),
    HousePart(path = "m396 105 27-13 25 13v75l-25 13-27-26Z", fill = SolidColor(Color(0xFFC5CFB9)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m423 117 25-12v75l-25 13Z", fill = SolidColor(Color(0xFF9EB59B)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m392 104 30-16 30 15-30 16Z", fill = SolidColor(Color(0xFFE9EADB)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m170 265 49 24v54l-49-24Z", fill = SolidColor(Color(0xFFB7D7C4)), stroke = SolidColor(Color(0xFFFFFEF5)), strokeWidth = 7.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m195 277 0 54m-25-39 49 24", fill = null, stroke = SolidColor(Color(0xFFFFFEF5)), strokeWidth = 4.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m253 305 43 21v102l-43-22Z", fill = SolidColor(Color(0xFF438062)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m261 319 26 13v39l-26-13Z", fill = SolidColor(Color(0xFFBED8BF)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m288 384 0 8", fill = null, stroke = SolidColor(Color(0xFFF3E2AC)), strokeWidth = 4.0f, cap = StrokeCap.Round, alpha = 1f),
    HousePart(path = "m349 329 37-19v50l-37 20Zm59-30 36-19v50l-36 19Z", fill = SolidColor(Color(0xFF97BAA2)), stroke = SolidColor(Color(0xFFEDF0DF)), strokeWidth = 6.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m368 319 0 51m58-61v31", fill = null, stroke = SolidColor(Color(0xFFEDF0DF)), strokeWidth = 3.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m249 408 51 25 15 24-69-34Z", fill = SolidColor(Color(0xFFB9C2AB)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m246 423 69 34v9l-69-33Z", fill = SolidColor(Color(0xFF9DA997)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m373 392 42-21 37 18-41 23Z", fill = SolidColor(Color(0xFFF7F7EC)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m373 392 38 20v42l-38-19Z", fill = SolidColor(Color(0xFFC6CEC0)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m411 412 41-23v44l-41 21Z", fill = SolidColor(Color(0xFFA4B7A0)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(oval = Rect(392.0f, 381.0f, 432.0f, 401.0f), fill = SolidColor(Color(0xFF7A9580)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(oval = Rect(399.0f, 385.0f, 425.0f, 397.0f), fill = null, stroke = SolidColor(Color(0xFFC9D4C2)), strokeWidth = 2.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m417 420 27-14m-27 21 27-14m-27 21 27-14", fill = null, stroke = SolidColor(Color(0xFF738F76)), strokeWidth = 2.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "M113 362v-75m-7 28 7 7 12-17", fill = null, stroke = SolidColor(Color(0xFF7D8E62)), strokeWidth = 7.0f, cap = StrokeCap.Round, alpha = 1f),
    HousePart(oval = Rect(80.0f, 231.0f, 144.0f, 327.0f), fill = SolidColor(Color(0xFF749868)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(oval = Rect(81.0f, 232.0f, 123.0f, 308.0f), fill = SolidColor(Color(0xFF8AA879)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "M493 351v-56", fill = null, stroke = SolidColor(Color(0xFF7D8E62)), strokeWidth = 6.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(oval = Rect(469.0f, 250.0f, 517.0f, 324.0f), fill = SolidColor(Color(0xFF83A171)), stroke = null, strokeWidth = 0.0f, cap = StrokeCap.Butt, alpha = 1f),
    HousePart(path = "m158 380 64 31m-63-41 61 31", fill = null, stroke = SolidColor(Color(0xFF7D9C70)), strokeWidth = 13.0f, cap = StrokeCap.Round, alpha = 1f),
    HousePart(path = "m327 460 33 16m-7-29 33 16m-7-29 33 16", fill = null, stroke = SolidColor(Color(0xFFF3F1E4)), strokeWidth = 10.0f, cap = StrokeCap.Butt, alpha = 1f),
)

@Composable
fun HouseArt(modifier: Modifier = Modifier) {
    val paths = remember { HOUSE_PARTS.map { part -> part.path?.let { PathParser().parsePathString(it).toPath() } } }
    Canvas(modifier = modifier) {
        val s = minOf(size.width / HOUSE_VIEW_W, size.height / HOUSE_VIEW_H)
        val dx = (size.width - HOUSE_VIEW_W * s) / 2f
        val dy = size.height - HOUSE_VIEW_H * s
        translate(dx, dy) {
            scale(s, s, pivot = Offset.Zero) {
                HOUSE_PARTS.forEachIndexed { index, part ->
                    val path: Path? = paths[index]
                    part.fill?.let { brush ->
                        if (path != null) drawPath(path, brush, alpha = part.alpha)
                        part.oval?.let { drawOval(brush, it.topLeft, it.size, alpha = part.alpha) }
                    }
                    part.stroke?.let { brush ->
                        val style = Stroke(width = part.strokeWidth, cap = part.cap)
                        if (path != null) drawPath(path, brush, alpha = part.alpha, style = style)
                        part.oval?.let { drawOval(brush, it.topLeft, it.size, alpha = part.alpha, style = style) }
                    }
                }
            }
        }
    }
}
