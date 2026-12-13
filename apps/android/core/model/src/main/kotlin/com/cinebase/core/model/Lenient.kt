@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package com.cinebase.core.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

// The server builds JSON from TMDB, AniList and SQLite, so the same field can arrive as a
// number, a string, "" or 0/1 depending on the source (e.g. release_year: 2010 | "2010" | "").
// These serializers accept all of those and map "nothing useful" to null.

private fun Decoder.primitiveOrNull(): JsonPrimitive? {
    val element = (this as? JsonDecoder)?.decodeJsonElement() ?: return null
    if (element is JsonNull) return null
    return element as? JsonPrimitive
}

object LenientString : KSerializer<String?> {
    override val descriptor = PrimitiveSerialDescriptor("LenientString", PrimitiveKind.STRING)
    override fun deserialize(decoder: Decoder): String? =
        decoder.primitiveOrNull()?.content?.takeIf { it.isNotBlank() }
    override fun serialize(encoder: Encoder, value: String?) {
        if (value == null) encoder.encodeNull() else encoder.encodeString(value)
    }
}

object LenientDouble : KSerializer<Double?> {
    override val descriptor = PrimitiveSerialDescriptor("LenientDouble", PrimitiveKind.DOUBLE)
    override fun deserialize(decoder: Decoder): Double? {
        val p = decoder.primitiveOrNull() ?: return null
        return p.doubleOrNull ?: p.content.toDoubleOrNull()
    }
    override fun serialize(encoder: Encoder, value: Double?) {
        if (value == null) encoder.encodeNull() else encoder.encodeDouble(value)
    }
}

object LenientInt : KSerializer<Int?> {
    override val descriptor = PrimitiveSerialDescriptor("LenientInt", PrimitiveKind.INT)
    override fun deserialize(decoder: Decoder): Int? {
        val p = decoder.primitiveOrNull() ?: return null
        return p.content.toIntOrNull() ?: p.doubleOrNull?.toInt()
    }
    override fun serialize(encoder: Encoder, value: Int?) {
        if (value == null) encoder.encodeNull() else encoder.encodeInt(value)
    }
}

/** true / false / 1 / 0 / "1" / "true" */
object LenientBoolean : KSerializer<Boolean> {
    override val descriptor = PrimitiveSerialDescriptor("LenientBoolean", PrimitiveKind.BOOLEAN)
    override fun deserialize(decoder: Decoder): Boolean {
        val p = decoder.primitiveOrNull() ?: return false
        return p.booleanOrNull ?: (p.content == "1" || p.doubleOrNull?.let { it != 0.0 } == true)
    }
    override fun serialize(encoder: Encoder, value: Boolean) = encoder.encodeBoolean(value)
}
