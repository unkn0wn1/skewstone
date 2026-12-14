-- The showcase sheet no longer sets radii, shadow, spacing or type scale. Those are the showcase shape.
-- A site that already chose showcase, and never set a shape field, keeps that look.
-- A brand that already has any shape field is left as stored. Page documents are not brand heads, so they stay.
-- The same statement changes nothing on a second run, because the shape fields are then set.
UPDATE `versions`
SET `doc` = json_set(
  `doc`,
  '$.shape',
  json('{"corners":"round","controls":"pill","shadow":"lifted","density":"airy","scale":"display","headings":"heavy","images":"plain"}')
)
WHERE `id` IN (
  SELECT `draft_version_id` FROM `brand_packs` WHERE `draft_version_id` IS NOT NULL
  UNION
  SELECT `published_version_id` FROM `brand_packs` WHERE `published_version_id` IS NOT NULL
)
AND json_extract(`doc`, '$.theme') = 'showcase'
AND json_extract(`doc`, '$.shape.corners') IS NULL
AND json_extract(`doc`, '$.shape.controls') IS NULL
AND json_extract(`doc`, '$.shape.shadow') IS NULL
AND json_extract(`doc`, '$.shape.density') IS NULL
AND json_extract(`doc`, '$.shape.scale') IS NULL
AND json_extract(`doc`, '$.shape.headings') IS NULL
AND json_extract(`doc`, '$.shape.images') IS NULL;
