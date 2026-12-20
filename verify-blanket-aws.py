"""Run in AWS CloudShell with python3. Read-only, no record or credential output."""
import hashlib
import io
import urllib.request
import zipfile
import boto3

region = 'ap-southeast-2'
stack = 'blanket-run-prod'
origin = 'https://blanket-run-8bvwmg.amplify.app'
pool = 'ap-southeast-2_d3E3lcMk3'
client_id = '60nnqkc2jhbf76bc9lf1bfs08'
api_id = '73u6dvjwch'
table = stack + '-table'
session = boto3.Session(region_name=region)


def check(label, ok):
    print('PASS' if ok else 'MISMATCH', label)


def digest(data):
    return hashlib.sha256(data.replace(b'\r\n', b'\n')).hexdigest()


def inspect_stack():
    cf = session.client('cloudformation')
    info = cf.describe_stacks(StackName=stack)['Stacks'][0]
    print('Stack status', info['StackStatus'])
    check('origin parameter', any(p['ParameterKey'] == 'AllowedOrigins' and p['ParameterValue'] == origin
                                  for p in info['Parameters']))
    outputs = {p['OutputKey']:p['OutputValue'] for p in info['Outputs']}
    check('stack outputs', all(outputs.get(k) == v for k,v in {
        'ApiEndpoint':f'https://{api_id}.execute-api.{region}.amazonaws.com',
        'UserPoolId':pool, 'UserPoolClientId':client_id, 'TableName':table, 'AwsRegion':region}.items()))
    template = cf.get_template(StackName=stack, TemplateStage='Original')['TemplateBody']
    if isinstance(template,str):
        check('template text identical (SAM packaging may change CodeUri)',digest(template.encode())=='5d14537801ee6ef170a071f61d42d6b29e2217571b3893df283d65a8c6f86797')


def inspect_lambda():
    cf = session.client('cloudformation')
    fn = cf.describe_stack_resource(StackName=stack, LogicalResourceId='BlanketRunFunction')['StackResourceDetail']['PhysicalResourceId']
    result = session.client('lambda').get_function(FunctionName=fn)
    c = result['Configuration']
    print('Lambda',c['State'],c.get('LastUpdateStatus'),c['LastModified'])
    check('Lambda configuration', all(c.get(k)==v for k,v in {
        'Runtime':'python3.12','Handler':'handler.handler','MemorySize':256,'Timeout':15}.items()))
    env = c['Environment']['Variables']
    check('Lambda environment', all(env.get(k)==v for k,v in {
        'TABLE_NAME':table,'USER_POOL_ID':pool,'USER_POOL_CLIENT_ID':client_id,
        'AUTH_MODE':'cognito','ALLOWED_ORIGINS':origin}.items()))
    with urllib.request.urlopen(result['Code']['Location'], timeout=30) as r:
        with zipfile.ZipFile(io.BytesIO(r.read())) as z:
            check('deployed handler.py identical to corrected local source',
                  digest(z.read('handler.py'))=='66eaf3b2598db9a2aa0093afb551e3f1aae169af254e7f216430e90e70a091ac')


def inspect_table():
    db = session.client('dynamodb')
    t = db.describe_table(TableName=table)['Table']
    check('DynamoDB status and billing',t['TableStatus']=='ACTIVE' and t['BillingModeSummary']['BillingMode']=='PAY_PER_REQUEST')
    check('DynamoDB keys',{k['AttributeName']:k['KeyType'] for k in t['KeySchema']}=={'PK':'HASH','SK':'RANGE'})
    ttl=db.describe_time_to_live(TableName=table)['TimeToLiveDescription']
    check('TTL',ttl.get('AttributeName')=='ttl' and ttl['TimeToLiveStatus']=='ENABLED')
    backups=db.describe_continuous_backups(TableName=table)['ContinuousBackupsDescription']
    check('point-in-time recovery',backups['PointInTimeRecoveryDescription']['PointInTimeRecoveryStatus']=='ENABLED')


def inspect_pool():
    auth=session.client('cognito-idp')
    p=auth.describe_user_pool(UserPoolId=pool)['UserPool']
    check('admin provisioning only',p['AdminCreateUserConfig']['AllowAdminCreateUserOnly'])
    c=auth.describe_user_pool_client(UserPoolId=pool,ClientId=client_id)['UserPoolClient']
    check('public SRP client',not c.get('ClientSecret') and {'ALLOW_USER_SRP_AUTH','ALLOW_REFRESH_TOKEN_AUTH'}<=set(c['ExplicitAuthFlows']))
    groups={g['GroupName'] for page in auth.get_paginator('list_groups').paginate(UserPoolId=pool) for g in page['Groups']}
    for group in ['Admins','Volunteers','Donors','Shelters']:
        check(group+' group',group in groups)
        if group in groups:
            users=auth.list_users_in_group(UserPoolId=pool,GroupName=group,Limit=60)['Users']
            print(group,'enabled confirmed users in first page',sum(u['Enabled'] and u['UserStatus']=='CONFIRMED' for u in users))


def inspect_api():
    api=session.client('apigatewayv2')
    cors=api.get_api(ApiId=api_id)['CorsConfiguration']
    check('CORS',cors['AllowOrigins']==[origin] and set(cors['AllowMethods'])=={'GET','POST','PATCH','OPTIONS'}
          and {h.lower() for h in cors['AllowHeaders']}=={'content-type','authorization','idempotency-key','x-idempotency-key'}
          and cors.get('MaxAge')==300)
    routes={r['RouteKey']:r for r in api.get_routes(ApiId=api_id)['Items']}
    check('routes and auth',{k:v.get('AuthorizationType') for k,v in routes.items()}==
          {'GET /api/health':'NONE','OPTIONS /api/{proxy+}':'NONE','ANY /api/{proxy+}':'JWT'})
    proxy=routes['ANY /api/{proxy+}']
    jwt=api.get_authorizer(ApiId=api_id,AuthorizerId=proxy['AuthorizerId'])['JwtConfiguration']
    check('JWT issuer and audience',jwt['Issuer']==f'https://cognito-idp.{region}.amazonaws.com/{pool}' and jwt['Audience']==[client_id])
    integration=api.get_integration(ApiId=api_id,IntegrationId=proxy['Target'].split('/')[-1])
    fn=session.client('cloudformation').describe_stack_resource(StackName=stack,LogicalResourceId='BlanketRunFunction')['StackResourceDetail']['PhysicalResourceId']
    check('API targets stack Lambda',fn in integration['IntegrationUri'] and integration['PayloadFormatVersion']=='2.0')


for inspect in (inspect_stack,inspect_lambda,inspect_table,inspect_pool,inspect_api):
    try:
        inspect()
    except Exception as error:
        print('UNVERIFIED',inspect.__name__,getattr(error,'response',{}).get('Error',{}).get('Code',type(error).__name__))
