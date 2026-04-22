import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface ListNotesParams {
  owner_email?: string;
  date_from?: string;
  date_to?: string;
  processed?: boolean;
  archived?: boolean;
  feature_id?: string;
  customer_id?: string;
  limit?: number;
}

export class ListNotesTool extends BaseTool<ListNotesParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_note_list',
      'List customer feedback notes',
      {
        type: 'object',
        properties: {
          owner_email: {
            type: 'string',
            description: 'Filter by note owner email',
          },
          date_from: {
            type: 'string',
            format: 'date',
            description: 'Filter notes created after this date (YYYY-MM-DD)',
          },
          date_to: {
            type: 'string',
            format: 'date',
            description: 'Filter notes created before this date (YYYY-MM-DD)',
          },
          processed: {
            type: 'boolean',
            description: 'Filter by processed status',
          },
          archived: {
            type: 'boolean',
            description: 'Filter by archived status',
          },
          feature_id: {
            type: 'string',
            description: 'Filter notes linked to a specific feature (UUID)',
          },
          customer_id: {
            type: 'string',
            description: 'Filter notes linked to a specific customer or company (UUID)',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            default: 20,
            description: 'Maximum number of notes to return',
          },
        },
      },
      {
        requiredPermissions: [Permission.NOTES_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to notes',
      },
      apiClient,
      logger
    );
  }

  /** Resolve a company ID to its name via GET /entities/{id} */
  private async resolveEntityName(id: string): Promise<string | null> {
    try {
      const response = await this.apiClient.get<any>(`/entities/${id}`);
      const fields =
        response?.data?.fields ??
        response?.fields ??
        response?.data ??
        response;
      return fields?.name ?? fields?.domain ?? null;
    } catch {
      return null;
    }
  }

  /** Resolve a user ID to a display label (name + email) via GET /v2/users/{id} */
  private async resolveUserLabel(id: string): Promise<string | null> {
    try {
      const response = await this.apiClient.get<any>(
        `/users/${id}`,
        {},
        { baseURL: 'https://api.productboard.com/v2' }
      );
      const data = response?.data ?? response;
      const fields = data?.fields ?? data;
      const email: string | null = fields?.email ?? data?.email ?? null;
      const name: string | null =
        fields?.name ?? fields?.displayName ?? data?.name ?? null;
      if (name && email) return `${name} <${email}>`;
      return email ?? name ?? null;
    } catch {
      return null;
    }
  }

  protected async executeInternal(params: ListNotesParams = {}): Promise<unknown> {
    this.logger.info('Listing notes (v2)');

    const limit = params.limit ?? 20;
    const v2Config = { baseURL: 'https://api.productboard.com/v2' };

    let notes: any[];

    if (params.feature_id || params.customer_id) {
      // POST /v2/notes/search supports relationship filtering
      const filter: Record<string, any> = {};

      if (params.processed !== undefined || params.archived !== undefined || params.owner_email) {
        filter.fields = {};
        if (params.processed !== undefined) filter.fields.processed = params.processed;
        if (params.archived !== undefined) filter.fields.archived = params.archived;
        if (params.owner_email) filter.fields.owner = [{ email: params.owner_email }];
      }

      if (params.date_from || params.date_to) {
        filter.createdAt = {};
        if (params.date_from) filter.createdAt.from = `${params.date_from}T00:00:00Z`;
        if (params.date_to) filter.createdAt.to = `${params.date_to}T23:59:59Z`;
      }

      const relationships: Record<string, any> = {};
      if (params.feature_id) relationships.link = [{ id: params.feature_id }];
      if (params.customer_id) relationships.customer = [{ id: params.customer_id }];
      filter.relationships = relationships;

      const response = await this.apiClient.post<any>(
        '/notes/search',
        { data: { filter } },
        v2Config
      );
      notes = (response?.data ?? []).slice(0, limit);
    } else {
      // GET /v2/notes with cursor-based pagination
      const queryParams: Record<string, any> = {};
      if (params.owner_email) queryParams['owner[email]'] = params.owner_email;
      if (params.processed !== undefined) queryParams.processed = params.processed;
      if (params.archived !== undefined) queryParams.archived = params.archived;
      if (params.date_from) queryParams.createdFrom = `${params.date_from}T00:00:00Z`;
      if (params.date_to) queryParams.createdTo = `${params.date_to}T23:59:59Z`;

      notes = [];
      let cursor: string | null = null;

      do {
        const pageParams = cursor
          ? { ...queryParams, pageCursor: cursor }
          : queryParams;

        const response: any = await this.apiClient.get<any>('/notes', pageParams, v2Config);
        const page: any[] = response?.data ?? [];
        notes.push(...page);

        const nextUrl: string | null = response?.links?.next ?? null;
        if (nextUrl) {
          try {
            cursor = new URL(nextUrl).searchParams.get('pageCursor');
          } catch {
            cursor = null;
          }
        } else {
          cursor = null;
        }
      } while (cursor && notes.length < limit);

      notes = notes.slice(0, limit);
    }

    // Collect unique company and user IDs from customer relationships
    const companyIds = [
      ...new Set(
        notes.flatMap((note: any) => {
          const rels: any[] = note.relationships?.data ?? [];
          return rels
            .filter((r: any) => r.type === 'customer' && r.target?.type === 'company')
            .map((r: any) => r.target?.id)
            .filter((id: any): id is string => typeof id === 'string');
        })
      ),
    ];

    const userIds = [
      ...new Set(
        notes.flatMap((note: any) => {
          const rels: any[] = note.relationships?.data ?? [];
          return rels
            .filter((r: any) => r.type === 'customer' && r.target?.type === 'user')
            .map((r: any) => r.target?.id)
            .filter((id: any): id is string => typeof id === 'string');
        })
      ),
    ];

    // Resolve IDs → display labels in parallel
    const companyNames = new Map<string, string>();
    const userLabels = new Map<string, string>();

    await Promise.all([
      ...companyIds.map(async (id) => {
        const name = await this.resolveEntityName(id);
        if (name) companyNames.set(id, name);
      }),
      ...userIds.map(async (id) => {
        const label = await this.resolveUserLabel(id);
        if (label) userLabels.set(id, label);
      }),
    ]);

    const stripHtml = (s: string) =>
      s
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();

    const formatDate = (d: string | undefined) =>
      d ? new Date(d).toISOString().slice(0, 10) : undefined;

    const formattedNotes = notes.map((note: any, i: number) => {
      const f = note.fields ?? {};

      const name = f.name ?? 'Untitled Note';
      const noteId = note.id ?? '?';
      const noteType = note.type ?? 'unknown';

      // Dates may be top-level or inside fields depending on the endpoint
      const createdAt = formatDate(note.createdAt ?? f.createdAt);
      const updatedAt = formatDate(note.updatedAt ?? f.updatedAt);

      // Owner email
      const owner = f.owner?.email ?? f.creator?.email ?? 'Unknown';

      // Tags: array of {name: string}
      const tags = Array.isArray(f.tags)
        ? f.tags
            .map((t: any) => (typeof t === 'object' ? t.name : t))
            .filter(Boolean)
            .join(', ')
        : '';

      // Content: string for textNote, array of parts for conversationNote
      let content = '';
      if (typeof f.content === 'string') {
        content = stripHtml(f.content);
      } else if (Array.isArray(f.content)) {
        content = f.content
          .map((part: any) => {
            const who = part.authorName ?? part.authorType ?? 'Unknown';
            const text = stripHtml(String(part.content ?? ''));
            return `[${who}]: ${text}`;
          })
          .join(' | ');
      }

      // Customer / company from relationships
      const rels: any[] = note.relationships?.data ?? [];
      const customerRel = rels.find((r: any) => r.type === 'customer');
      let customer: string | null = null;
      let company: string | null = null;

      if (customerRel) {
        const target = customerRel.target;
        if (target?.type === 'user') {
          customer = userLabels.get(target.id) ?? target.email ?? `ID: ${target.id}`;
        } else if (target?.type === 'company') {
          company =
            companyNames.get(target.id) ??
            target.name ??
            target.domain ??
            `ID: ${target.id}`;
        }
      }

      // Feature links
      const featureLinks = rels
        .filter((r: any) => r.type === 'link')
        .map((r: any) => r.target?.id)
        .filter(Boolean);

      // Source from metadata
      const source =
        note.metadata?.source?.system ??
        note.metadata?.source?.origin ??
        null;

      // State label
      const stateLabel = f.archived
        ? 'archived'
        : f.processed === true
        ? 'processed'
        : f.processed === false
        ? 'unprocessed'
        : null;

      const lines: string[] = [
        `${i + 1}. ${name} (ID: ${noteId})`,
        `   Type:    ${noteType}`,
        `   Owner:   ${owner}`,
      ];
      if (stateLabel) lines.push(`   State:   ${stateLabel}`);
      if (customer) lines.push(`   Customer: ${customer}`);
      if (company) lines.push(`   Company: ${company}`);
      if (source) lines.push(`   Source:  ${source}`);
      if (createdAt)
        lines.push(
          `   Created: ${createdAt}${
            updatedAt && updatedAt !== createdAt ? `  (updated ${updatedAt})` : ''
          }`
        );
      if (tags) lines.push(`   Tags:    ${tags}`);
      if (featureLinks.length > 0)
        lines.push(`   Features: ${featureLinks.join(', ')}`);
      if (content) lines.push(`   Content: ${content}`);

      return lines.join('\n');
    });

    const summary =
      formattedNotes.length > 0
        ? `Found ${formattedNotes.length} note${formattedNotes.length !== 1 ? 's' : ''}:\n\n` +
          formattedNotes.join('\n\n')
        : 'No notes found.';

    return { content: [{ type: 'text', text: summary }] };
  }
}
