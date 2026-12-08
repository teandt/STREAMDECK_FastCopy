using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

internal sealed record ConfiguredJob(string? JobName, string? Label, string? ProgressPattern)
{
    public bool IsValid => !string.IsNullOrWhiteSpace(JobName) && !JobName.Any(char.IsControl);
    public string? DisplayLabel => string.IsNullOrWhiteSpace(Label) ? JobName : Label;

    // The state and mutex are shared by all IDs that refer to the registration.
    public string Key => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JobName!.ToUpperInvariant())));
}

internal sealed record LocalConfig(string? FcpPath, Dictionary<string, ConfiguredJob?>? Jobs)
{
    private sealed record CatalogEntry(string Id, ConfiguredJob Job, bool Visible = true);

    public static LocalConfig? Read(string directory) =>
        StateStore.ReadJson<LocalConfig>(Path.Combine(directory, "config.json"));

    public ConfiguredJob? FindJob(string id) => ReadCatalog().FirstOrDefault(entry => entry.Id == id)?.Job;

    public void PrintCatalog()
    {
        var catalog = ReadCatalog().Select(entry => new
        {
            entry.Id,
            entry.Job.Key,
            Label = entry.Job.DisplayLabel,
            entry.Visible,
        });
        Console.WriteLine(JsonSerializer.Serialize(catalog, StateStore.Json));
    }

    private List<CatalogEntry> ReadCatalog()
    {
        var configured = (Jobs ?? []).Where(entry => !string.IsNullOrWhiteSpace(entry.Key) && entry.Value is { IsValid: true })
            .Select(entry => new CatalogEntry(entry.Key, entry.Value!)).ToArray();
        var titles = FastCopySettings.ReadJobNames(FcpPath);
        if (titles is null) return configured.ToList();

        var registered = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var title in titles)
        {
            if (!title.Any(char.IsControl)) registered.TryAdd(title, title);
        }
        var catalog = new List<CatalogEntry>();
        foreach (var entry in configured)
        {
            if (registered.TryGetValue(entry.Job.JobName!, out var title))
                catalog.Add(entry with { Job = entry.Job with { JobName = title } });
        }

        var aliases = catalog.ToLookup(entry => entry.Job.JobName!, StringComparer.OrdinalIgnoreCase);
        var ids = catalog.Select(entry => entry.Id).ToHashSet(StringComparer.Ordinal);
        foreach (var title in registered.Values)
        {
            var alias = aliases[title].FirstOrDefault();
            var job = alias?.Job ?? new ConfiguredJob(title, null, null);
            string id = "fastcopy:" + job.Key;
            if (!ids.Add(id)) continue;
            // Keep automatically assigned keys valid after the addition of a named override.
            catalog.Add(new CatalogEntry(id, job, Visible: alias is null));
        }
        return catalog;
    }
}
