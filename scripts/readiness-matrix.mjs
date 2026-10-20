// Called from readiness-api.mjs with isolated synthetic fixtures.
export async function permissionMatrix({ clients, gst, plain, user, customer, sale, category, lens, brandLogo }) {
  const rows = [];
  const routes = [
    ["GET", "/api/health", undefined, [200, 200, 200]],
    ["GET", "/api/auth/setup", undefined, [200, 200, 200]],
    ["GET", "/api/auth/session", undefined, [200, 200, 200]],
    ["POST", "/api/auth/setup", {}, [404, 404, 404]],
    ["POST", "/api/auth/login", {}, [422, 422, 422]],
    ["GET", "/api/auth/me", undefined, [401, 200, 200]],
    ["POST", "/api/auth/change-password", {}, [401, 422, 422]],
    ["GET", "/api/auth/admin-check", undefined, [401, 403, 200]],
    ["GET", "/api/audit", undefined, [401, 403, 200]],
    ["GET", "/api/settings/theme", undefined, [200, 200, 200]],
    ["PUT", "/api/settings/theme", {}, [401, 403, 422]],
    ["GET", "/api/settings/general", undefined, [401, 403, 200]],
    ["PUT", "/api/settings/general", {}, [401, 403, 422]],
    ["GET", "/api/shops", undefined, [401, 200, 200]],
    ["GET", `/api/shops/${gst.id}`, undefined, [401, 403, 200]],
    ["POST", "/api/shops", {}, [401, 403, 422]],
    ["PATCH", "/api/shops", { id: gst.id, name: gst.name }, [401, 403, 200]],
    ["DELETE", `/api/shops/${plain.id}`, undefined, [401, 403, 409]],
    ["GET", "/api/brand-logos", undefined, [401, 200, 200]],
    ["POST", "/api/brand-logos", {}, [401, 403, 422]],
    ["PATCH", "/api/brand-logos", brandLogo ? { id: brandLogo.id, name: brandLogo.name } : {}, [401, 403, 200]],
    ["DELETE", `/api/brand-logos/${brandLogo?.id ?? crypto.randomUUID()}`, undefined, [401, 403, 200]],
    ["GET", "/api/users", undefined, [401, 403, 200]],
    ["GET", `/api/users/billers?shop_id=${gst.id}`, undefined, [401, 200, 200]],
    ["GET", `/api/users/billers?shop_id=${plain.id}`, undefined, [401, 403, 200]],
    ["POST", "/api/users", {}, [401, 403, 422]],
    ["PATCH", "/api/users", { id: user.id, name: user.name }, [401, 403, 200]],
    ["POST", `/api/users/${user.id}/reset-password`, {}, [401, 403, 422]],
    ["PUT", `/api/users/${user.id}/shops`, { shop_ids: [gst.id] }, [401, 403, 200]],
    ["POST", `/api/users/${crypto.randomUUID()}/revoke-sessions`, {}, [401, 403, 404]],
    ["GET", "/api/categories", undefined, [401, 200, 200]],
    ["POST", "/api/categories", {}, [401, 422, 422]],
    ["PATCH", "/api/categories", { id: category.id, name: category.name }, [401, 200, 200]],
    ["PATCH", "/api/categories", { id: category.id, active: false }, [401, 403, 200]],
    ["PATCH", "/api/categories", { id: category.id, sort_order: 7 }, [401, 403, 200]],
    ["DELETE", `/api/categories/${category.id}`, undefined, [401, 403, 200]],
    ["GET", "/api/lens-names", undefined, [401, 200, 200]],
    ["POST", "/api/lens-names", {}, [401, 422, 422]],
    ["PATCH", "/api/lens-names", { id: lens.id, name: lens.name }, [401, 200, 200]],
    ["PATCH", "/api/lens-names", { id: lens.id, active: true }, [401, 403, 200]],
    ["PATCH", "/api/lens-names", { id: lens.id, sort_order: 7 }, [401, 403, 200]],
    ["DELETE", `/api/lens-names/${lens.id}`, undefined, [401, 403, 200]],
    ["GET", "/api/customers", undefined, [401, 200, 200]],
    ["POST", "/api/customers", {}, [401, 422, 422]],
    ["GET", `/api/customers/${customer.id}`, undefined, [401, 200, 200]],
    ["PATCH", `/api/customers/${customer.id}`, { name: customer.name }, [401, 200, 200]],
    ["GET", `/api/customers/${customer.id}/prescriptions`, undefined, [401, 200, 200]],
    ["POST", `/api/customers/${customer.id}/prescriptions`, {}, [401, 422, 422]],
    ["GET", "/api/sales", undefined, [401, 200, 200]],
    ["POST", "/api/sales", {}, [401, 422, 422]],
    ["GET", `/api/sales/${sale.id}`, undefined, [401, 200, 200]],
    ["POST", `/api/sales/${sale.id}/payments`, {}, [401, 422, 422]],
    ["POST", `/api/sales/${sale.id}/refund`, {}, [401, 403, 422]],
    ["POST", `/api/sales/${sale.id}/cancel`, {}, [401, 403, 422]],
    ["GET", `/api/reports/today?shop=${gst.id}`, undefined, [401, 200, 200]],
    ["GET", `/api/reports/day?shop=${gst.id}`, undefined, [401, 200, 200]],
    ["GET", `/api/reports/dues?shop=${gst.id}`, undefined, [401, 200, 200]],
    ...["customers", "sales", "payments", "prescriptions", "audit"].map((entity) => ["GET", `/api/export/${entity}.csv`, undefined, [401, 403, 200]])
  ];
  for (const [method, path, body, expected] of routes) {
    for (const [index, [role, request]] of Object.entries(clients).entries()) {
      const result = await request(method, path, body);
      rows.push({ route: `${method} ${path}`, role, expected: expected[index], actual: result.status });
    }
  }
  return rows;
}
