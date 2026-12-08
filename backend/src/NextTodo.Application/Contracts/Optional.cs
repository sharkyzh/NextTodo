namespace NextTodo.Application.Contracts;

public readonly struct Optional<T>
{
    public bool HasValue { get; }
    public T Value { get; }

    public Optional(T value)
    {
        HasValue = true;
        Value = value;
    }

    public static Optional<T> Undefined => default;

    public static implicit operator Optional<T>(T value) => new(value);
}
