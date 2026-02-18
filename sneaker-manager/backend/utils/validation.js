const { z } = require('zod');

const productCreateSchema = z.object({
  sku: z.string().min(1).max(50),
  name: z.string().min(1).max(255),
  brand: z.string().max(100).optional(),
  colorway: z.string().max(255).optional(),
  size: z.string().min(1).max(20),
  size_type: z.enum(['US', 'EU', 'UK', 'CM']).default('US'),
  condition: z.enum(['new_no_defects', 'new_with_defects']).default('new_no_defects'),
  quantity: z.number().int().positive().default(1),
  cost_price: z.number().positive().optional(),
  notes: z.string().max(1000).optional(),
  image_url: z.string().url().optional(),
  platforms: z.object({
    stockx: z.object({ enabled: z.boolean(), ask_price: z.number().positive() }).optional(),
    ebay: z.object({ enabled: z.boolean(), ask_price: z.number().positive() }).optional(),
    goat: z.object({ enabled: z.boolean(), ask_price: z.number().positive() }).optional(),
  }).optional(),
});

const productUpdateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  brand: z.string().max(100).optional(),
  colorway: z.string().max(255).optional(),
  size: z.string().min(1).max(20).optional(),
  size_type: z.enum(['US', 'EU', 'UK', 'CM']).optional(),
  condition: z.enum(['new_no_defects', 'new_with_defects']).optional(),
  quantity: z.number().int().positive().optional(),
  cost_price: z.number().positive().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  image_url: z.string().url().nullable().optional(),
});

const repriceApplySchema = z.object({
  productId: z.number().int().positive(),
  prices: z.record(
    z.enum(['stockx', 'ebay', 'goat']),
    z.number().positive()
  ),
});

const repriceAutoSchema = z.object({
  productId: z.number().int().positive(),
  belowLowestAskBy: z.number().positive().default(1),
});

const loginSchema = z.object({
  password: z.string().min(1),
});

const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(1000).default(50),
});

function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({
        error: 'Validation failed',
        details: result.error.issues.map(i => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      });
    }
    req.validated = result.data;
    next();
  };
}

function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return res.status(400).json({
        error: 'Invalid query parameters',
        details: result.error.issues.map(i => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      });
    }
    req.pagination = result.data;
    next();
  };
}

function validateId(req, res, next) {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id < 1) {
    return res.status(400).json({ error: 'Invalid ID parameter' });
  }
  req.params.id = id;
  next();
}

module.exports = {
  productCreateSchema,
  productUpdateSchema,
  repriceApplySchema,
  repriceAutoSchema,
  loginSchema,
  paginationSchema,
  validate,
  validateQuery,
  validateId,
};
