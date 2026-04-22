import { BaseTool } from '../base.js';
import { ProductboardAPIClient, buildEntityParams } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';
interface ProductHierarchyParams {
  product_id?: string;
  depth?: number;
  include_features?: boolean;
}

export class ProductHierarchyTool extends BaseTool<ProductHierarchyParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_product_hierarchy',
      'Get the complete product hierarchy tree',
      {
        type: 'object',
        properties: {
          product_id: {
            type: 'string',
            description: 'Root product ID (optional, defaults to all top-level products)',
          },
          depth: {
            type: 'integer',
            minimum: 1,
            maximum: 5,
            default: 3,
            description: 'Maximum depth of hierarchy to retrieve',
          },
          include_features: {
            type: 'boolean',
            default: false,
            description: 'Include features under each product (fetches all features with pagination)',
          },
        },
      },
      {
        requiredPermissions: [Permission.PRODUCTS_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to products',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: ProductHierarchyParams): Promise<unknown> {
    this.logger.info('Getting product hierarchy');

    const maxDepth = params.depth ?? 3;

    const allProducts = await this.apiClient.getAllV2Entities<any>(
      '/entities', buildEntityParams('product', ['name'])
    );

    // Build parent → children map from relationships.data[]
    const childrenMap: Map<string | null, any[]> = new Map();
    for (const product of allProducts) {
      const rels: any[] = product.relationships?.data ?? [];
      const parentRel = rels.find((r: any) => r.type === 'parent');
      const parentId: string | null = parentRel?.target?.id ?? null;
      if (!childrenMap.has(parentId)) childrenMap.set(parentId, []);
      childrenMap.get(parentId)!.push(product);
    }

    // Determine root nodes
    let roots: any[];
    if (params.product_id) {
      // Roots are direct children of the specified product
      roots = childrenMap.get(params.product_id) ?? [];
    } else {
      // Top-level products have no parent (parentId === null) or a parent
      // not present in the fetched set (treat as root)
      const allIds = new Set(allProducts.map((p: any) => p.id));
      roots = allProducts.filter((p: any) => {
        const rels: any[] = p.relationships?.data ?? [];
        const parentRel = rels.find((r: any) => r.type === 'parent');
        const parentId: string | null = parentRel?.target?.id ?? null;
        return parentId === null || !allIds.has(parentId);
      });
    }

    // Fetch features and group by parent product
    const featuresByProduct: Map<string, any[]> = new Map();
    if (params.include_features) {
      const allFeatures = await this.apiClient.getAllV2Entities<any>(
        '/entities', buildEntityParams('feature', ['name', 'status', 'timeframe'])
      );
      for (const feat of allFeatures) {
        const rels = feat.relationships?.data;
        if (!Array.isArray(rels)) continue;
        const parent = rels.find((r: any) => r.type === 'parent');
        const productId = parent?.target?.id;
        if (productId) {
          if (!featuresByProduct.has(productId)) {
            featuresByProduct.set(productId, []);
          }
          featuresByProduct.get(productId)!.push(feat);
        }
      }
    }

    const formatTree = (items: any[], indent = 0): string =>
      items.map(p => {
        const f = p.fields || p;
        let line = `${'  '.repeat(indent)}• ${f.name || 'Untitled'} (ID: ${p.id})\n`;
        const productFeatures = featuresByProduct.get(p.id);
        if (productFeatures?.length) {
          line += `${'  '.repeat(indent + 1)}${productFeatures.length} features:\n`;
          line += productFeatures.map((feat: any) => {
            const ff = feat.fields || {};
            const tf = ff.timeframe;
            const tfStr = tf?.startDate ? ` [${tf.startDate} to ${tf.endDate}]` : '';
            return `${'  '.repeat(indent + 2)}⤷ ${ff.name || 'Untitled Feature'} (ID: ${feat.id})${tfStr}\n`;
          }).join('');
        }
        if (indent + 1 < maxDepth) {
          const children = childrenMap.get(p.id) ?? [];
          if (children.length > 0) {
            line += formatTree(children, indent + 1);
          }
        }
        return line;
      }).join('');

    let totalFeatures = 0;
    for (const feats of featuresByProduct.values()) totalFeatures += feats.length;

    const summary = allProducts.length > 0
      ? `Product hierarchy (${allProducts.length} products` +
        (params.include_features ? `, ${totalFeatures} features mapped` : '') +
        `):\n\n` + formatTree(roots)
      : 'No products found.';

    return { content: [{ type: 'text', text: summary }] };
  }
}
