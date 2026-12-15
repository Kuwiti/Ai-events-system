import { randomBytes, randomUUID, scryptSync } from 'node:crypto';

export async function localStaff(client,email,password,role) {
  const salt=randomBytes(16).toString('hex');
  const digest=scryptSync(password,salt,64).toString('hex');
  const {rows}=await client.query(`INSERT INTO club.staff(id,email,role,local_password) VALUES($1,$2,$3,$4)
    ON CONFLICT(email) DO UPDATE SET local_password=EXCLUDED.local_password RETURNING id`,[randomUUID(),email,role,`${salt}:${digest}`]);
  return rows[0].id;
}
