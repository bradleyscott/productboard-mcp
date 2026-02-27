import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface CreateNoteParams {
  content: string;
  title?: string;
  customer_email?: string;
  company_name?: string;
  source?: 'email' | 'call' | 'meeting' | 'survey' | 'support' | 'social';
  tags?: string[];
  feature_ids?: string[];
}

export class CreateNoteTool extends BaseTool<CreateNoteParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_note_create',
      'Create a customer feedback note',
      {
        type: 'object',
        required: ['content'],
        properties: {
          content: {
            type: 'string',
            description: 'Note content (customer feedback)',
          },
          title: {
            type: 'string',
            description: 'Note title/summary',
          },
          customer_email: {
            type: 'string',
            format: 'email',
            description: 'Customer email address',
          },
          company_name: {
            type: 'string',
            description: 'Customer company name',
          },
          source: {
            type: 'string',
            enum: ['email', 'call', 'meeting', 'survey', 'support', 'social'],
            description: 'Feedback source',
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Tags for categorization',
          },
          feature_ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Feature IDs to link this note to',
          },
        },
      },
      {
        requiredPermissions: [Permission.NOTES_WRITE],
        minimumAccessLevel: AccessLevel.WRITE,
        description: 'Requires write access to notes',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: CreateNoteParams): Promise<unknown> {
    this.logger.info('Creating note');

    const toHtml = (text: string) =>
      text.startsWith('<') ? text : `<p>${text}</p>`;

    // Build v1 /notes request body
    const body: Record<string, unknown> = {
      title: params.title || params.content.slice(0, 100),
      content: toHtml(params.content),
    };

    if (params.customer_email) {
      body.user = { email: params.customer_email };
    }
    if (params.company_name) {
      body.company = { domain: params.company_name };
    }
    if (params.tags && params.tags.length > 0) {
      body.tags = params.tags;
    }
    if (params.source) {
      body.source = { origin: params.source };
    }

    // The /notes endpoint is v1 — different base URL and requires X-Version header
    const response = await this.apiClient.post('/notes', body, {
      baseURL: 'https://api.productboard.com',
      headers: { 'X-Version': '1' },
    });

    return {
      success: true,
      data: response,
    };
  }
}