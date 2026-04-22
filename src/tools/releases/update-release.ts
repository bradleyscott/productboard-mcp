import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface UpdateReleaseParams {
  id: string;
  name?: string;
  release_date?: string;
  description?: string;
  status?: string;
  release_group_id?: string;
}

export class UpdateReleaseTool extends BaseTool<UpdateReleaseParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_release_update',
      'Update an existing release',
      {
        type: 'object',
        required: ['id'],
        properties: {
          id: {
            type: 'string',
            description: 'Release ID to update',
          },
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
          status: {
            type: 'string',
            description: 'Release status (workspace-specific values, e.g. "Planned", "Released")',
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

  protected async executeInternal(params: UpdateReleaseParams): Promise<unknown> {
    this.logger.info('Updating release', { id: params.id });

    const { id, release_group_id, description, status, ...rest } = params;

    if (Object.keys(rest).length === 0 && !release_group_id && !description && !status) {
      return {
        success: false,
        error: 'No update fields provided',
      };
    }

    const fields: Record<string, unknown> = { ...rest };
    if (description) fields.description = description.startsWith('<') ? description : `<p>${description}</p>`;
    if (status) fields.state = { name: status };

    const requestData: Record<string, unknown> = { fields };
    if (release_group_id) {
      requestData.relationships = [{ type: 'parent', target: { id: release_group_id } }];
    }

    const response = await this.apiClient.patch(`/entities/${id}`, { data: requestData });

    return {
      success: true,
      data: response,
    };
  }
}
