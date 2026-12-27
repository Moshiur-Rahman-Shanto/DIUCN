/*
 * CampusQ settings. This is the only file you need to edit.
 *
 * Supabase Dashboard > Project Settings > API Keys
 *   supabaseUrl : the project URL, e.g. https://abcdefgh.supabase.co
 *   supabaseKey : the "publishable" key (or the older "anon" key)
 *
 * Both values are safe to publish, because the database rules decide what
 * each person can do. Never put the "secret" or "service_role" key here.
 */
window.CAMPUSQ_CONFIG = {
  supabaseUrl: "https://fjvdfuyqkqlssslpfchq.supabase.co",
  supabaseKey: "sb_publishable_LEogUpsh1hinzuU4h2__zg_ghXTB2OY",

  // Must match private.allowed_email_domains in supabase/schema.sql
  emailDomain: "diu.edu.bd",

  // Turn on after enabling the Google provider in Supabase
  googleSignIn: false,

  // Optional: filled into the proctor email form
  proctorEmail: ""
};
