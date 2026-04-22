import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface CreateReleaseParams {
  name: string;
  release_date: string;
  description?: string;
  release_group_id?: string;
}

export class CreateReleaseTool extends BaseTool<CreateReleaseParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_release_create',
      'Create a new release',
      {
        type: 'object',
        required: ['name', 'release_date'],
        properties: {
          name: {
            type: 'string',
            description: 'Release name/version',
          },
          release_date: {
            type: 'string',
            format: 'date',
            description: 'Release date (YYYY-MM-DD)',
          },
          description: {
            type: 'string',
            description: 'Release description',
          },
          release_group_id: {
            type: 'string',
            description: 'Parent release group ID',
          },
        },
      },
      {
        requiredPermissions: [Permission.RELEASES_WRITE],
        minimumAccessLevel: AccessLevel.WRITE,
        description: 'Requires write access to releases',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: CreateReleaseParams): Promise<unknown> {
    this.logger.info('Creating release', { name: params.name });

    const { release_group_id, description, ...rest } = params;
    const fields: Record<string, unknown> = { ...rest };
    if (description) fields.description = description.startsWith('<') ? description : `<p>${description}</p>`;

    const requestData: Record<string, unknown> = { type: 'release', fields };
    if (release_group_id) {
      requestData.relationships = [{ type: 'parent', target: { id: release_group_id } }];
    }

    const response = await this.apiClient.post('/entities', { data: requestData });

    return {
      success: true,
      data: response,
    };
  }
}