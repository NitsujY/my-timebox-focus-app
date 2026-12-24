import { partitionReposByFavorite, type OpenCodeRepo } from "../lib/opencode";
import { shortRepo } from "../lib/todoist/helpers";

export function RepoSelectOptions({
  repos,
  favoriteProjects = [],
}: {
  repos: OpenCodeRepo[];
  favoriteProjects?: string[];
}) {
  const { favorites, others } = partitionReposByFavorite(repos, favoriteProjects);
  if (favorites.length === 0) {
    return (
      <>
        {repos.map((r) => (
          <option key={r.label} value={r.label}>
            {shortRepo(r.label)} ({r.dir})
          </option>
        ))}
      </>
    );
  }
  return (
    <>
      <optgroup label="★ Favorites">
        {favorites.map((r) => (
          <option key={r.label} value={r.label}>
            ★ {shortRepo(r.label)} ({r.dir})
          </option>
        ))}
      </optgroup>
      {others.length > 0 && (
        <optgroup label="All projects">
          {others.map((r) => (
            <option key={r.label} value={r.label}>
              {shortRepo(r.label)} ({r.dir})
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}
