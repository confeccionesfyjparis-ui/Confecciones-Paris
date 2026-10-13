-- ============================================================
-- Personal fijo (liquidación manual que siempre aparece en cada corte).
-- Pégalo completo en el SQL Editor de Supabase y dale Run.
--
-- Qué hace:
-- 1. Agrega la columna employees.fixed_salary (si tiene valor = personal fijo).
-- 2. Carga las 13 personas con su valor base. Si la persona ya existe como
--    colaborador (mismo nombre, o mismo primer nombre si hay una sola y no
--    tiene producción por destajo) la reutiliza; si no, la crea.
-- 3. Al final muestra la lista para que verifiques que quedó bien.
-- ============================================================

ALTER TABLE employees ADD COLUMN IF NOT EXISTS fixed_salary NUMERIC(14,2);

DO $$
DECLARE
  p RECORD;
  v_id UUID;
  v_cnt INT;
BEGIN
  FOR p IN
    SELECT * FROM (VALUES
      ('Lina Ortiz', 650000),
      ('Oscar Mendoza', 480000),
      ('David Restrepo', 550000),
      ('Luz Rueda', 460000),
      ('Amparo', 420000),
      ('Yorlan', 450000),
      ('Juliana', 450000),
      ('Isabel', 450000),
      ('Irene', 410000),
      ('Leidy', 410000),
      ('Sara', 410000),
      ('Evelin', 390000),
      ('Isabela', 300000)
    ) AS t(person_name, amount)
  LOOP
    v_id := NULL;

    -- 1) nombre exacto (sin importar mayúsculas/espacios)
    SELECT id INTO v_id FROM employees
      WHERE lower(btrim(name)) = lower(btrim(p.person_name)) LIMIT 1;

    -- 2) mismo primer nombre, solo si es único y nunca ha registrado producción
    IF v_id IS NULL THEN
      SELECT COUNT(*) INTO v_cnt FROM employees
        WHERE lower(split_part(btrim(name), ' ', 1)) = lower(split_part(btrim(p.person_name), ' ', 1));
      IF v_cnt = 1 THEN
        SELECT e.id INTO v_id FROM employees e
          WHERE lower(split_part(btrim(e.name), ' ', 1)) = lower(split_part(btrim(p.person_name), ' ', 1))
            AND NOT EXISTS (SELECT 1 FROM production_records pr WHERE pr.employee_id = e.id);
      END IF;
    END IF;

    IF v_id IS NULL THEN
      INSERT INTO employees (name, pin_hash, active, fixed_salary)
        VALUES (p.person_name, crypt(gen_random_uuid()::text, gen_salt('bf')), true, p.amount);
      RAISE NOTICE 'Creada: %', p.person_name;
    ELSE
      UPDATE employees SET fixed_salary = p.amount, active = true WHERE id = v_id;
      RAISE NOTICE 'Reutilizada: %', p.person_name;
    END IF;
  END LOOP;
END $$;

SELECT name, fixed_salary FROM employees WHERE fixed_salary IS NOT NULL ORDER BY fixed_salary DESC, name;
