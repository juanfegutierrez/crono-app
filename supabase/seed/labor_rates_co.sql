insert into labor_rates (
  pais, vigente_desde, vigente_hasta, hora_nocturna_inicio, hora_nocturna_fin,
  recargo_nocturno_pct, extra_diurna_pct, extra_nocturna_pct, recargo_dominical_festivo_pct,
  extra_dominical_diurna_pct, extra_dominical_nocturna_pct, recargo_nocturno_dominical_pct,
  horas_semana_legal
) values
  ('CO', '2000-01-01', '2025-06-30', '21:00', '06:00', 0.35, 0.25, 0.75, 0.75, 1.00, 1.50, 1.10, 44),
  ('CO', '2025-07-01', '2025-12-24', '21:00', '06:00', 0.35, 0.25, 0.75, 0.80, 1.05, 1.55, 1.15, 44),
  ('CO', '2025-12-25', '2026-06-30', '19:00', '06:00', 0.35, 0.25, 0.75, 0.80, 1.05, 1.55, 1.15, 44),
  ('CO', '2026-07-01', '2026-07-14', '19:00', '06:00', 0.35, 0.25, 0.75, 0.90, 1.15, 1.65, 1.25, 44),
  ('CO', '2026-07-15', '2027-06-30', '19:00', '06:00', 0.35, 0.25, 0.75, 0.90, 1.15, 1.65, 1.25, 42),
  ('CO', '2027-07-01', null, '19:00', '06:00', 0.35, 0.25, 0.75, 1.00, 1.25, 1.75, 1.35, 42)
on conflict (pais, vigente_desde) do nothing;
