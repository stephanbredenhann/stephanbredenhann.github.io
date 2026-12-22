using Npgsql;

namespace Site;

/// <summary>One result row. Column names become the JSON names, so a report is just its query.</summary>
public sealed class Row : Dictionary<string, object?>
{
    public T Get<T>(string name) => (T)this[name]!;
}

/// <summary>Plain SQL for the statistics, where EF would only be in the way. Arguments are always bound as $1, $2, ...</summary>
public sealed class Sql(NpgsqlDataSource source)
{
    public async Task<List<Row>> Rows(string sql, params IEnumerable<object?> args)
    {
        await using var cmd = Bind(source.CreateCommand(sql), args);
        await using var reader = await cmd.ExecuteReaderAsync();
        var rows = new List<Row>();
        while (await reader.ReadAsync())
        {
            var row = new Row();
            for (var i = 0; i < reader.FieldCount; i++) row[reader.GetName(i)] = reader.IsDBNull(i) ? null : reader.GetValue(i);
            rows.Add(row);
        }
        return rows;
    }

    public async Task<Row> One(string sql, params IEnumerable<object?> args) => (await Rows(sql, args)).Single();

    public async Task<int> Run(string sql, params IEnumerable<object?> args)
    {
        await using var cmd = Bind(source.CreateCommand(sql), args);
        return await cmd.ExecuteNonQueryAsync();
    }

    public static NpgsqlCommand Bind(NpgsqlCommand cmd, IEnumerable<object?> args)
    {
        foreach (var a in args) cmd.Parameters.Add(new NpgsqlParameter { Value = a ?? DBNull.Value });
        return cmd;
    }
}
