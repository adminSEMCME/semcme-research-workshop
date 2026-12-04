import { decodeResourceFile, validateResourceBytes } from "./resource-files.js";
import { query, withTransaction } from "./db.js";
import { hashToken, randomToken } from "./security.js";

export async function findUserByEmail(email) {
  const result = await query(
    `
      SELECT *
      FROM rws_users
      WHERE email = $1
        AND registration_status = 'REGISTERED'
      LIMIT 1
    `,
    [email]
  );
  return result.rows[0] || null;
}

export async function upsertUserFromRegistration(registration) {
  const result = await query(
    `
      INSERT INTO rws_users (
        email,
        full_name,
        first_name,
        last_name,
        member_institution,
        organization,
        degree,
        role_title,
        specialty,
        constant_contact_contact_id,
        constant_contact_registration_id,
        constant_contact_event_id,
        constant_contact_track_key,
        registration_status,
        registered_at,
        synced_at,
        raw_data,
        registration_revision
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, COALESCE($15::timestamp, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP, $16::jsonb, $17)
      ON CONFLICT (email)
      DO UPDATE SET
        full_name = COALESCE(EXCLUDED.full_name, rws_users.full_name),
        first_name = COALESCE(EXCLUDED.first_name, rws_users.first_name),
        last_name = COALESCE(EXCLUDED.last_name, rws_users.last_name),
        member_institution = COALESCE(EXCLUDED.member_institution, rws_users.member_institution),
        organization = COALESCE(EXCLUDED.organization, rws_users.organization),
        degree = COALESCE(EXCLUDED.degree, rws_users.degree),
        role_title = CASE
          WHEN EXCLUDED.role_title IS NOT NULL THEN EXCLUDED.role_title
          WHEN LOWER(COALESCE(rws_users.role_title, '')) LIKE 'summary for registration id:%' THEN NULL
          ELSE rws_users.role_title
        END,
        specialty = COALESCE(EXCLUDED.specialty, rws_users.specialty),
        constant_contact_contact_id = EXCLUDED.constant_contact_contact_id,
        constant_contact_registration_id = EXCLUDED.constant_contact_registration_id,
        constant_contact_event_id = EXCLUDED.constant_contact_event_id,
        constant_contact_track_key = EXCLUDED.constant_contact_track_key,
        registration_status = EXCLUDED.registration_status,
        registration_revision = EXCLUDED.registration_revision,
        registered_at = COALESCE(EXCLUDED.registered_at, rws_users.registered_at),
        raw_data = CASE
          WHEN EXCLUDED.raw_data = '{}'::jsonb THEN rws_users.raw_data
          ELSE EXCLUDED.raw_data
        END,
        synced_at = CURRENT_TIMESTAMP
      RETURNING *
    `,
    [
      registration.email,
      registration.fullName || null,
      registration.firstName || null,
      registration.lastName || null,
      registration.memberInstitution || null,
      registration.organization || registration.memberInstitution || null,
      registration.degree || null,
      registration.roleTitle || null,
      registration.specialty || null,
      registration.contactId || null,
      registration.registrationId || null,
      registration.eventId || null,
      registration.trackKey || null,
      registration.registrationStatus || "REGISTERED",
      registration.registrationTime || null,
      JSON.stringify(registration.rawData || {}),
      registration.registrationRevision || ""
    ]
  );
  return result.rows[0];
}

export async function updateUserRegistrationStatus(email, registrationStatus) {
  const result = await query(
    "UPDATE rws_users SET registration_status = $2, synced_at = CURRENT_TIMESTAMP WHERE email = $1 RETURNING *",
    [email, registrationStatus]
  );
  return result.rows[0] || null;
}

export async function listUsers() {
  const result = await query(
    `
      SELECT
        id,
        email,
        full_name,
        first_name,
        last_name,
        member_institution,
        organization,
        degree,
        role_title,
        specialty,
        registration_status,
        registered_at,
        synced_at,
        last_login_at,
        created_at
      FROM rws_users
      ORDER BY COALESCE(last_login_at, synced_at, registered_at, created_at) DESC, email ASC
    `
  );
  return result.rows;
}

export async function createMagicLink(userId, request) {
  const token = randomToken(32);
  const result = await query(
    `
      INSERT INTO rws_magic_links (
        user_id,
        token_hash,
        expires_at,
        requested_ip,
        requested_user_agent
      )
      VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '15 minutes', $3, $4)
      RETURNING expires_at
    `,
    [userId, hashToken(token), request.ip, request.get("user-agent") || null]
  );
  return { token, expiresAt: result.rows[0].expires_at };
}

export async function consumeMagicLink(rawToken) {
  const tokenHash = hashToken(rawToken);

  return withTransaction(async (client) => {
    const result = await client.query(
      `
        SELECT ml.*, u.email, u.full_name
        FROM rws_magic_links ml
        JOIN rws_users u ON u.id = ml.user_id
        WHERE ml.token_hash = $1
          AND ml.used_at IS NULL
          AND ml.expires_at > CURRENT_TIMESTAMP
          AND u.registration_status = 'REGISTERED'
        FOR UPDATE
      `,
      [tokenHash]
    );
    const link = result.rows[0];
    if (!link) return null;

    await client.query("UPDATE rws_magic_links SET used_at = CURRENT_TIMESTAMP WHERE id = $1", [link.id]);
    await client.query("UPDATE rws_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1", [link.user_id]);

    return {
      id: link.user_id,
      email: link.email,
      full_name: link.full_name
    };
  });
}

export async function createSession(userId) {
  const token = randomToken(32);
  const result = await query(
    "INSERT INTO rws_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '24 hours') RETURNING expires_at",
    [userId, hashToken(token)]
  );
  return { token, expiresAt: result.rows[0].expires_at };
}

export async function findUserBySessionToken(rawToken) {
  if (!rawToken) return null;
  const result = await query(
    `
      SELECT u.*
      FROM rws_sessions s
      JOIN rws_users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > CURRENT_TIMESTAMP
        AND s.created_at > CURRENT_TIMESTAMP - INTERVAL '24 hours'
        AND u.registration_status = 'REGISTERED'
      LIMIT 1
    `,
    [hashToken(rawToken)]
  );
  return result.rows[0] || null;
}

export async function revokeSession(rawToken) {
  if (!rawToken) return;
  await query("UPDATE rws_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE token_hash = $1", [hashToken(rawToken)]);
}

export async function getIntegrationTokens(provider) {
  const result = await query("SELECT * FROM rws_integration_tokens WHERE provider = $1", [provider]);
  return result.rows[0] || null;
}

export async function saveIntegrationTokens(provider, tokens) {
  await query(
    `
      INSERT INTO rws_integration_tokens (provider, access_token, refresh_token)
      VALUES ($1, $2, $3)
      ON CONFLICT (provider)
      DO UPDATE SET access_token = EXCLUDED.access_token,
                    refresh_token = COALESCE(EXCLUDED.refresh_token, rws_integration_tokens.refresh_token)
    `,
    [provider, tokens.accessToken || null, tokens.refreshToken || null]
  );
}

export function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}

export async function getLibraryContent({ includeHidden = false } = {}) {
  const visibility = includeHidden ? "" : "WHERE s.is_visible = TRUE";
  const sectionResult = await query(
    `
      SELECT *
      FROM rws_library_sections s
      ${visibility}
      ORDER BY s.display_order ASC, s.name ASC
    `
  );

  if (!sectionResult.rows.length) return [];

  const itemResult = await query(
    `
      SELECT i.id, i.section_id, i.title, i.speaker, i.resource_date, i.url, i.item_type, i.display_order, i.is_visible, i.file_name, i.file_type
      FROM rws_library_items i
      JOIN rws_library_sections s ON s.id = i.section_id
      WHERE i.section_id = ANY($1::bigint[])
        ${includeHidden ? "" : "AND i.is_visible = TRUE AND s.is_visible = TRUE"}
      ORDER BY i.section_id ASC, i.display_order ASC, i.title ASC
    `,
    [sectionResult.rows.map((section) => section.id)]
  );

  const itemsBySection = new Map();
  itemResult.rows.forEach((item) => {
    if (!itemsBySection.has(String(item.section_id))) itemsBySection.set(String(item.section_id), []);
    itemsBySection.get(String(item.section_id)).push(item);
  });

  return sectionResult.rows.map((section) => ({
    ...section,
    items: itemsBySection.get(String(section.id)) || []
  }));
}

export async function saveLibrarySection(section) {
  const name = String(section.name || "").trim();
  if (!name) throw Object.assign(new Error("Section name is required."), { status: 400 });
  const slug = slugify(section.slug || name);
  if (!section.id) {
    const result = await query(
      `
        INSERT INTO rws_library_sections (name, slug, description, display_order, is_visible, learning_key)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `,
      [
        name,
        slug,
        String(section.description || "").trim() || null,
        Number(section.displayOrder || section.display_order || 0),
        section.isVisible ?? section.is_visible ?? true,
        'lecture-' + randomToken(16)
      ]
    );
    return result.rows[0];
  }
  const result = await query(
    `
      UPDATE rws_library_sections
      SET name = $2,
          slug = $3,
          description = $4,
          display_order = $5,
          is_visible = $6
      WHERE id = $1
      RETURNING *
    `,
    [
      section.id || null,
      name,
      slug,
      String(section.description || "").trim() || null,
      Number(section.displayOrder || section.display_order || 0),
      section.isVisible ?? section.is_visible ?? true
    ]
  );
  return result.rows[0];
}

export async function deleteLibrarySection(id) {
  await query("DELETE FROM rws_library_sections WHERE id = $1", [id]);
}

export async function saveLibraryItem(item) {
  const title = String(item.title || "").trim();
  const url = String(item.url || "").trim();
  const fileMode = item.sourceMode === 'file';
  let file = fileMode && item.file ? decodeResourceFile(item.file) : null;
  if (!item.sectionId && !item.section_id) throw Object.assign(new Error("Section is required."), { status: 400 });
  if (!title) throw Object.assign(new Error("Title is required."), { status: 400 });
  if (!fileMode) {
    let parsed;
    try { parsed = new URL(url); } catch {}
    if (!parsed || !['https:', 'http:'].includes(parsed.protocol)) throw Object.assign(new Error("Enter a full HTTP or HTTPS resource URL, or choose Upload file."), { status: 400 });
  }
  return withTransaction(async client => {
    if (fileMode && item.uploadId) {
      const upload = (await client.query("SELECT * FROM rws_resource_uploads WHERE id=$1 AND created_at > CURRENT_TIMESTAMP - INTERVAL '1 day' FOR UPDATE", [String(item.uploadId)])).rows[0];
      if (!upload || upload.file_data.length !== upload.total_bytes) throw Object.assign(new Error('The upload is incomplete or expired. Select the file and save again.'), { status: 400 });
      file = validateResourceBytes(upload.file_name, upload.file_data);
      await client.query('DELETE FROM rws_resource_uploads WHERE id=$1', [String(item.uploadId)]);
    }
    const existing = item.id ? (await client.query('SELECT id, file_name FROM rws_library_items WHERE id=$1 FOR UPDATE', [item.id])).rows[0] : null;
    if (item.id && !existing) throw Object.assign(new Error('This resource no longer exists. Refresh the page.'), { status: 404 });
    if (fileMode && !file && !existing?.file_name) throw Object.assign(new Error('Choose a file to upload.'), { status: 400 });
    const values = [item.sectionId || item.section_id, title, String(item.speaker || '').trim() || null,
      String(item.date || item.resource_date || '').trim() || null, fileMode ? '' : url,
      String(item.itemType || item.item_type || 'resource'), Number(item.displayOrder || item.display_order || 0),
      item.isVisible ?? item.is_visible ?? true, file?.data || null, file?.name || null, file?.type || null];
    if (!item.id) {
      return (await client.query(`INSERT INTO rws_library_items
        (section_id,title,speaker,resource_date,url,item_type,display_order,is_visible,file_data,file_name,file_type)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, values)).rows[0];
    }
    // Keep the saved attachment when editing metadata; switching to a link removes it.
    return (await client.query(`UPDATE rws_library_items SET section_id=$1,title=$2,speaker=$3,
      resource_date=$4,url=$5,item_type=$6,display_order=$7,is_visible=$8,
      file_data=CASE WHEN $13 THEN COALESCE($9,file_data) ELSE NULL END,
      file_name=CASE WHEN $13 THEN COALESCE($10,file_name) ELSE NULL END,
      file_type=CASE WHEN $13 THEN COALESCE($11,file_type) ELSE NULL END
      WHERE id=$12 RETURNING id`, [...values, item.id, fileMode])).rows[0];
  });
}

export async function deleteLibraryItem(id) {
  await query("DELETE FROM rws_library_items WHERE id = $1", [id]);
}

export async function replaceLibraryContent(library) {
  return withTransaction(async (client) => {
    await client.query("DELETE FROM rws_library_items");
    await client.query("DELETE FROM rws_library_sections");

    const savedSections = [];
    for (const [sectionIndex, section] of (library.sections || []).entries()) {
      const sectionResult = await client.query(
        `
          INSERT INTO rws_library_sections (name, slug, description, display_order, is_visible, learning_key)
          VALUES ($1, $2, $3, $4, TRUE, $2)
          RETURNING *
        `,
        [
          String(section.name || "").trim(),
          slugify(section.id || section.slug || section.name),
          String(section.description || "").trim() || null,
          sectionIndex,
        ],
      );
      const savedSection = sectionResult.rows[0];
      savedSections.push(savedSection);

      for (const [itemIndex, item] of (section.items || []).entries()) {
        await client.query(
          `
            INSERT INTO rws_library_items (
              section_id,
              title,
              speaker,
              resource_date,
              url,
              item_type,
              display_order,
              is_visible
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
          `,
          [
            savedSection.id,
            String(item.title || "").trim(),
            String(item.speaker || "").trim() || null,
            String(item.date || "").trim() || null,
            String(item.url || "").trim(),
            String(item.type || item.itemType || (item.embedUrl ? "video" : "resource")).trim() || "resource",
            itemIndex,
          ],
        );
      }
    }

    return savedSections;
  });
}
