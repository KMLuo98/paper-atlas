import {normalizePaperJournal} from './core.js';

export const PAPER_LIST_COLUMNS = [
  'supplementary_files', 'references_edited_at', 'id', 'title', 'journal', 'journal_abbr', 'published_at',
  'doi', 'volume', 'issue', 'pages', 'authors', 'keywords', 'keyword_pairs', 'keywords_edited_at',
  'publication_status', 'tags', 'search_terms', 'references', 'summary', 'file_path', 'file_size',
  'original_filename', 'favorite', 'status', 'analysis_error', 'analysis_coverage', 'analyzed_at',
  'deleted_at', 'created_at', 'updated_at', 'citation_count', 'citation_source', 'citation_url',
  'citation_checked_at', 'arxiv_id', 'arxiv_date', 'preprint_url', 'publication_lookup_at', 'publication_lookup_status'
].join(',');

const collections = {
  paper: {table: 'papers', owner: 'user_id', fields: PAPER_LIST_COLUMNS, slot: 'papers', normalize: normalizePaperJournal},
  author: {table: 'author_profiles', owner: 'user_id', fields: '*', slot: 'authors'},
  profile: {table: 'profiles', owner: 'id', fields: '*', slot: 'profile'}
};
const rowPage = 200;
const changePage = 200;
const batchSize = 50;
const byNewest = (a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);

export function libraryRevision(value) {
  return typeof value === 'string' && /^(?:0|[1-9]\d{0,18})$/.test(value);
}

async function result(request) {
  const {data, error} = await request;
  if (error) throw error;
  return data;
}

function selectRows(db, owner, collection) {
  return db.from(collection.table).select(collection.fields).eq(collection.owner, owner);
}

function prepareRows(rows, collection) {
  const normalized = collection.normalize ? rows.map(collection.normalize) : rows;
  return collection.slot === 'papers' ? normalized.sort(byNewest) : normalized;
}

async function fullCollection(db, owner, collection) {
  if (collection.slot === 'profile') return result(selectRows(db, owner, collection).maybeSingle());
  const rows = [];
  let after;
  while (true) {
    let request = selectRows(db, owner, collection).order('id').limit(rowPage);
    if (after) request = request.gt('id', after);
    const page = await result(request);
    rows.push(...page);
    if (page.length < rowPage) return prepareRows(rows, collection);
    after = page.at(-1).id;
  }
}

async function bootstrap(db, owner, revision) {
  const [papers, authors, profile] = await Promise.all(
    Object.values(collections).map(collection => fullCollection(db, owner, collection))
  );
  return {revision, papers, authors, profile};
}

async function changesPage(db, after, until = null) {
  const page = await result(db.rpc('paper_atlas_library_changes', {p_after: after, p_until: until}));
  if (!libraryRevision(page?.revision) || !libraryRevision(page.until) || !Array.isArray(page.changes)) {
    throw new Error('Invalid library sync response');
  }
  return page;
}

async function updatedCollection(db, owner, collection, current, changes) {
  if (!changes.length) return current;
  if (collection.slot === 'profile') {
    return changes.at(-1).removed ? null : result(selectRows(db, owner, collection).maybeSingle());
  }
  const existing = new Map(current.map(row => [row.id, row]));
  const changedIds = [];
  for (const change of changes) {
    existing.delete(change.id);
    if (!change.removed) changedIds.push(change.id);
  }
  for (let start = 0; start < changedIds.length; start += batchSize) {
    const rows = await result(selectRows(db, owner, collection).in('id', changedIds.slice(start, start + batchSize)));
    for (const row of rows) existing.set(row.id, row);
  }
  const rows = [...existing.values()];
  return collection.slot === 'papers' ? rows.map(normalizePaperJournal).sort(byNewest) : rows;
}

export async function syncLibrary(db, owner, previous) {
  const from = previous?.revision ?? null;
  let page;
  try {
    page = await changesPage(db, from);
  } catch (error) {
    // Custom Supabase projects can still use the site before applying the sync migration.
    if (error.code === 'PGRST202' || error.code === '42883') return bootstrap(db, owner, null);
    throw error;
  }
  if (from === null || BigInt(from) > BigInt(page.revision)) return bootstrap(db, owner, page.revision);
  if (from === page.revision) return previous;

  const until = page.until;
  const changes = new Map();
  let cursor = from;
  for (;;) {
    for (const change of page.changes) {
      if (!Object.hasOwn(collections, change.kind) || !change.id || !libraryRevision(change.revision) ||
          BigInt(change.revision) <= BigInt(cursor) || BigInt(change.revision) > BigInt(until)) {
        throw new Error('Invalid library change');
      }
      changes.set(change.kind + ':' + change.id, change);
    }
    if (page.changes.length < changePage || page.changes.at(-1).revision === until) break;
    cursor = page.changes.at(-1).revision;
    page = await changesPage(db, cursor, until);
    if (page.until !== until) throw new Error('Library sync snapshot changed');
  }

  const [papers, authors, profile] = await Promise.all(Object.entries(collections).map(([kind, collection]) =>
    updatedCollection(db, owner, collection, previous[collection.slot], [...changes.values()].filter(change => change.kind === kind))));
  return {revision: until, papers, authors, profile};
}
