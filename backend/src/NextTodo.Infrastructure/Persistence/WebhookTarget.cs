using System.Net;
using System.Net.Sockets;
using Microsoft.Extensions.Configuration;
using NextTodo.Application.Common;

namespace NextTodo.Infrastructure.Persistence;

internal static class WebhookTarget
{
    private static readonly HttpRequestOptionsKey<bool> Internal = new("NextTodo.Webhook.Internal");
    private static readonly IPNetwork[] Private =
    [
        IPNetwork.Parse("10.0.0.0/8"), IPNetwork.Parse("172.16.0.0/12"), IPNetwork.Parse("192.168.0.0/16"),
        IPNetwork.Parse("fc00::/7")
    ];
    private static readonly IPNetwork[] Blocked =
    [
        IPNetwork.Parse("0.0.0.0/8"), IPNetwork.Parse("100.64.0.0/10"), IPNetwork.Parse("127.0.0.0/8"),
        IPNetwork.Parse("169.254.0.0/16"), IPNetwork.Parse("168.63.129.16/32"), IPNetwork.Parse("192.0.0.0/24"),
        IPNetwork.Parse("192.0.2.0/24"), IPNetwork.Parse("192.88.99.0/24"), IPNetwork.Parse("198.18.0.0/15"),
        IPNetwork.Parse("198.51.100.0/24"), IPNetwork.Parse("203.0.113.0/24"), IPNetwork.Parse("224.0.0.0/3"),
        IPNetwork.Parse("2001::/23"), IPNetwork.Parse("2001:db8::/32"), IPNetwork.Parse("2002::/16"),
        IPNetwork.Parse("3fff::/20"),
        // Cloud metadata services can also use IPv6 unique-local addresses.
        IPNetwork.Parse("fd00:ec2::254/128"), IPNetwork.Parse("fd20:ce::254/128")
    ];
    private static readonly IPNetwork GlobalV6 = IPNetwork.Parse("2000::/3");

    private static bool Allowed(IPAddress address, bool internalOnly)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        if (Blocked.Any(n => n.Contains(address))) return false;
        if (Private.Any(n => n.Contains(address))) return internalOnly;
        return !internalOnly && (address.AddressFamily == AddressFamily.InterNetwork || GlobalV6.Contains(address));
    }

    public static void Validate(IConfiguration configuration, Guid workspace, PushCredentials credentials)
    {
        if (credentials.ChatId != null || credentials.Secret is not { Length: >= 16 and <= 256 } secret ||
            secret != secret.Trim() || secret.Any(char.IsControl))
            throw UseCaseException.InvalidInput("WEBHOOK_SECRET",
                new("请填写 16 至 256 个字符的签名密钥。", "Enter a signing secret of 16 to 256 characters."));
        if (!TryParse(configuration, workspace, credentials.Address, out _, out _))
            throw UseCaseException.InvalidInput("WEBHOOK_URL", new("请使用公网 HTTPS 地址或管理员为此工作区允许的内网地址。",
                "Use a public HTTPS URL or an internal URL allowed for this workspace."));
    }

    private static bool TryParse(IConfiguration configuration, Guid workspace, string address, out Uri? url, out bool internalOnly)
    {
        url = null;
        internalOnly = false;
        if (address is not { Length: > 0 and <= 2048 } || address.Any(c => char.IsWhiteSpace(c) || char.IsControl(c))
            || address.IndexOfAny(['\\', '#']) >= 0 || !Uri.TryCreate(address, UriKind.Absolute, out url)
            || url.Scheme is not ("https" or "http") || url.Port < 1 || !string.IsNullOrEmpty(url.UserInfo)
            || url.HostNameType is not (UriHostNameType.Dns or UriHostNameType.IPv4 or UriHostNameType.IPv6))
            return false;

        string host;
        try { host = url.IdnHost.TrimEnd('.'); }
        catch (UriFormatException) { return false; }
        if (host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
            host.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase) || host.Contains('%')) return false;
        internalOnly = configuration.GetSection($"Webhooks:InternalTargets:{workspace:D}").GetChildren()
            .Any(entry => entry.Value == address);
        return (internalOnly || url.Scheme == "https") &&
            (!IPAddress.TryParse(host, out var ip) || Allowed(ip, internalOnly));
    }

    public static HttpRequestMessage? CreateRequest(IConfiguration configuration, Guid workspace, string address)
    {
        if (!TryParse(configuration, workspace, address, out var url, out var internalOnly)) return null;
        var request = new HttpRequestMessage(HttpMethod.Post, url);
        request.Options.Set(Internal, internalOnly);
        return request;
    }

    public static SocketsHttpHandler Handler() => new()
    {
        AllowAutoRedirect = false, UseCookies = false, UseProxy = false, ActivityHeadersPropagator = null,
        // A connection authorized for an internal endpoint must never serve a different URL or workspace.
        PooledConnectionLifetime = TimeSpan.Zero,
        ConnectCallback = ConnectAsync
    };

    internal sealed class BlockedAddressException : IOException;

    private static async ValueTask<Stream> ConnectAsync(SocketsHttpConnectionContext context, CancellationToken ct)
    {
        context.InitialRequestMessage.Options.TryGetValue(Internal, out var internalOnly);
        var endpoint = context.DnsEndPoint;
        var addresses = await Dns.GetHostAddressesAsync(endpoint.Host, ct);
        if (addresses.Length == 0 || addresses.Any(ip => !Allowed(ip, internalOnly)))
            throw new BlockedAddressException();

        // Connect to the checked IP directly. The original hostname is retained for TLS.
        SocketException? lastError = null;
        foreach (var resolved in addresses)
        {
            var ip = resolved.IsIPv4MappedToIPv6 ? resolved.MapToIPv4() : resolved;
            Socket? socket = null;
            try
            {
                socket = new Socket(ip.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                await socket.ConnectAsync(ip, endpoint.Port, ct);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch (SocketException ex)
            {
                socket?.Dispose();
                lastError = ex;
            }
            catch
            {
                socket?.Dispose();
                throw;
            }
        }
        throw lastError ?? new SocketException((int)SocketError.HostUnreachable);
    }
}
