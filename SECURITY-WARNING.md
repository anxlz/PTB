# ⚠️ CRITICAL SECURITY WARNING

## 🔐 Google Cloud Credentials Exposed in Repository

**Status**: Your Google Cloud service account credentials are currently tracked in git.

### Files at Risk:
- `credentials/google-cloud-key.json`
- `credentials/liquid-force-423716-h4-4756f2e7dd54.json`

These files contain sensitive API keys that could allow unauthorized access to your Google Cloud resources.

---

## 🚨 IMMEDIATE ACTION REQUIRED

### Step 1: Revoke Compromised Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Navigate to: **IAM & Admin** → **Service Accounts**
3. Find the service accounts for these credentials
4. **Delete** or **Disable** them immediately
5. Create new service accounts with fresh credentials

### Step 2: Remove from Git History

**⚠️ WARNING**: This operation modifies git history. Coordinate with your team first if this is a shared repository.

```bash
# Remove credentials from git tracking (keeps local files)
git rm --cached credentials/*.json

# Commit the removal
git commit -m "Remove exposed credentials from repository"

# If already pushed to remote, you need to force push (DANGEROUS)
# git push --force
```

### Step 3: Clean Up Git History (Advanced)

If credentials were already pushed to a remote repository:

**Option A: Using BFG Repo-Cleaner (Recommended)**
```bash
# Install BFG
# macOS: brew install bfg
# Linux: download from https://rtyley.github.io/bfg-repo-cleaner/

# Remove all JSON files from history
bfg --delete-files '*.json' --no-blob-protection

# Clean up
git reflog expire --expire=now --all && git gc --prune=now --aggressive

# Force push (coordinate with team)
git push --force
```

**Option B: Using git-filter-branch**
```bash
git filter-branch --force --index-filter \
  "git rm --cached --ignore-unmatch credentials/*.json" \
  --prune-empty --tag-name-filter cat -- --all

git push --force --all
git push --force --tags
```

### Step 4: Secure New Credentials

1. Generate new service account keys in Google Cloud Console
2. Download them to `credentials/` directory
3. Verify `.gitignore` contains: `credentials/`
4. **NEVER** commit them again

---

## ✅ Verification Checklist

- [ ] Old credentials revoked/deleted in Google Cloud Console
- [ ] New credentials generated
- [ ] Credentials removed from git (local and remote)
- [ ] `.gitignore` contains `credentials/`
- [ ] New credentials stored securely (NOT in git)
- [ ] Team members notified (if shared repo)
- [ ] Git history cleaned (if pushed to remote)

---

## 🔒 Future Prevention

### Use Google Secret Manager

Instead of storing credentials as files, use Google Secret Manager:

```bash
# Store secret
echo -n "your-api-key" | gcloud secrets create discord-bot-key --data-file=-

# Grant access to service account
gcloud secrets add-iam-policy-binding discord-bot-key \
  --member="serviceAccount:your-service-account@project.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

Update your code to fetch from Secret Manager:

```javascript
const {SecretManagerServiceClient} = require('@google-cloud/secret-manager');
const client = new SecretManagerServiceClient();

async function getSecret(name) {
  const [version] = await client.accessSecretVersion({
    name: `projects/PROJECT_ID/secrets/${name}/versions/latest`,
  });
  return version.payload.data.toString();
}
```

### Alternative: Use Replit Secrets

If deploying on Replit, use Replit's Secrets feature:
1. Go to Tools → Secrets
2. Add your API keys there
3. Access via `process.env.SECRET_NAME`

---

## 📚 Additional Resources

- [Google Cloud Security Best Practices](https://cloud.google.com/security/best-practices)
- [Removing Sensitive Data from Git](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)
- [BFG Repo-Cleaner](https://rtyley.github.io/bfg-repo-cleaner/)

---

**Need Help?** Contact your security team or refer to Google Cloud support.
