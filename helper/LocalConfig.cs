using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

internal sealed record ConfiguredJob(string? JobName, string? Label, string? ProgressPattern)
{
    public bool IsValid => !string.IsNullOrWhiteSpace(JobName) && !JobName.Any(char.IsControl);

    // The state and mutex are shared by all IDs that refer to the registration.
    public string Key => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JobName!.ToUpperInvariant())));
}

internal sealed record LocalConfig(string? FcpPath, Dictionary<string, ConfiguredJob?>? Jobs)
{
    public static LocalConfig? Read(string directory) =>
        StateStore.ReadJson<LocalConfig>(Path.Combine(directory, "config.json"));

    public ConfiguredJob? FindJob(string id) =>
        !string.IsNullOrWhiteSpace(id) && Jobs is not null && Jobs.TryGetValue(id, out var job)
            && job is { IsValid: true } ? job : null;

    public void PrintCatalog()
    {
        var catalog = from entry in Jobs ?? []
                      where !string.IsNullOrWhiteSpace(entry.Key) && entry.Value is { IsValid: true }
                      select new
                      {
                          Id = entry.Key,
                          entry.Value!.Key,
                          Label = string.IsNullOrWhiteSpace(entry.Value.Label) ? entry.Value.JobName : entry.Value.Label,
                      };
        Console.WriteLine(JsonSerializer.Serialize(catalog, StateStore.Json));
    }
}
