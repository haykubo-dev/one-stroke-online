#!/usr/bin/env bash
# Run after the one-time IAM-only setup stack reaches CREATE_COMPLETE.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${1:-}" != "--create-disposable-poc" ]]; then
  echo "Usage: bash scripts/deploy-auth-poc.sh --create-disposable-poc"
  exit 1
fi
export AWS_PAGER=""
export MSYS_NO_PATHCONV=1
if [[ -n "${AWS_ACCESS_KEY_ID:-}" || -n "${AWS_SECRET_ACCESS_KEY:-}" || -n "${AWS_SESSION_TOKEN:-}" ]]; then
  echo "Remove environment credentials; use the named login profile only." >&2
  exit 1
fi
args=(--profile oso-dev --region ap-northeast-1)
arn="$(aws sts get-caller-identity "${args[@]}" --query Arn --output text)"
if [[ ! "$arn" =~ ^arn:aws:iam::([0-9]{12}):user/one-stroke-dev$ ]]; then
  echo "Wrong AWS identity. Stop." >&2
  exit 1
fi
account="${BASH_REMATCH[1]}"
role="arn:aws:iam::${account}:role/oso-auth-poc-cfn-role"
npm run synth -- --quiet
npm run check:template
aws cloudformation create-stack "${args[@]}" \
  --stack-name oso-auth-poc \
  --template-body file://cdk.out/OsoAuthPoc.template.json \
  --role-arn "$role" \
  --resource-types AWS::DynamoDB::Table AWS::Logs::LogGroup AWS::Lambda::Function AWS::Lambda::Permission AWS::Cognito::UserPool AWS::Cognito::UserPoolClient AWS::ApiGatewayV2::Api AWS::ApiGatewayV2::Stage AWS::ApiGatewayV2::Integration AWS::ApiGatewayV2::Route AWS::ApiGatewayV2::Authorizer \
  --tags Key=Project,Value=ONE-STROKE-ONLINE Key=Environment,Value=auth-poc \
  --timeout-in-minutes 15
echo "Waiting for stack..."
if ! aws cloudformation wait stack-create-complete "${args[@]}" --stack-name oso-auth-poc; then
  echo "Stack creation not complete. Check events; do not broaden IAM permissions blindly." >&2
  aws cloudformation describe-stack-events "${args[@]}" --stack-name oso-auth-poc --query "StackEvents[?ResourceStatus=='CREATE_FAILED'].[LogicalResourceId,ResourceStatusReason]" --output table || true
  exit 1
fi
aws cloudformation describe-stacks "${args[@]}" --stack-name oso-auth-poc --query 'Stacks[0].StackStatus' --output text
