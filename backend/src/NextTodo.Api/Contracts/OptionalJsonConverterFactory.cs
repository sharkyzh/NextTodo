using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using NextTodo.Application.Contracts;

namespace NextTodo.Api.Contracts;

public sealed class OptionalJsonConverterFactory : JsonConverterFactory
{
    public override bool CanConvert(Type typeToConvert)
        => typeToConvert.IsGenericType && typeToConvert.GetGenericTypeDefinition() == typeof(Optional<>);

    public override JsonConverter CreateConverter(Type typeToConvert, JsonSerializerOptions options)
    {
        var innerType = typeToConvert.GetGenericArguments()[0];
        var converterType = typeof(OptionalJsonConverter<>).MakeGenericType(innerType);
        return (JsonConverter)Activator.CreateInstance(
            converterType,
            BindingFlags.Instance | BindingFlags.Public,
            binder: null,
            args: null,
            culture: null)!;
    }

    private sealed class OptionalJsonConverter<T> : JsonConverter<Optional<T>>
    {
        public override bool HandleNull => true;

        public override Optional<T> Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            if (reader.TokenType == JsonTokenType.Null)
            {
                var innerType = typeof(T);
                if (innerType.IsValueType && Nullable.GetUnderlyingType(innerType) is null)
                {
                    throw new JsonException($"Value cannot be null for non-nullable type '{innerType.Name}'.");
                }

                return new Optional<T>(default!);
            }

            // Report the outer JSON property path for primitive type mismatches.
            if (typeof(T) == typeof(string) && reader.TokenType != JsonTokenType.String)
            {
                throw new JsonException("Expected a JSON string.");
            }
            if ((typeof(T) == typeof(bool) || typeof(T) == typeof(bool?))
                && reader.TokenType is not (JsonTokenType.True or JsonTokenType.False))
            {
                throw new JsonException("Expected a JSON boolean.");
            }

            var value = JsonSerializer.Deserialize<T>(ref reader, options);
            return new Optional<T>(value!);
        }

        public override void Write(Utf8JsonWriter writer, Optional<T> value, JsonSerializerOptions options)
        {
            if (!value.HasValue)
            {
                writer.WriteNullValue();
                return;
            }

            JsonSerializer.Serialize(writer, value.Value, options);
        }
    }
}
